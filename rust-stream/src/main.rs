//! Carbon Stream to JSON lines: each slot, and each transaction touching ACCOUNTS, as one line on stdout.
use std::io::Write;
use std::process::ExitCode;

use carbium::stream::proto::subscribe_update::UpdateOneof;
use carbium::stream::proto::{SubscribeRequestFilterSlots, SubscribeRequestFilterTransactions};
use carbium::stream::{CarbiumStream, ReconnectOptions, StreamEvent, StreamFilters, StreamOptions};
use serde_json::json;

const MEMO_PROGRAM: &str = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";

#[tokio::main]
async fn main() -> ExitCode {
    dotenvy::dotenv().ok();
    let key = std::env::var("CARBIUM_KEY").unwrap_or_default();
    let mut accounts: Vec<String> = std::env::var("ACCOUNTS")
        .unwrap_or_default()
        .split(',')
        .map(str::trim)
        .filter(|a| !a.is_empty())
        .map(String::from)
        .collect();
    if accounts.is_empty() {
        accounts.push(MEMO_PROGRAM.into());
    }
    let watching = accounts.join(",");

    // Refuses a missing or malformed CARBIUM_KEY before any connection.
    let stream = match CarbiumStream::connect(StreamOptions::new(key)).await {
        Ok(stream) => stream,
        Err(error) => return stopped(&error),
    };
    let mut filters = StreamFilters::default();
    // One line per slot: only its processed status.
    filters.slots.insert(
        "slots".into(),
        SubscribeRequestFilterSlots {
            filter_by_commitment: Some(true),
            ..Default::default()
        },
    );
    filters.transactions.insert(
        "accounts".into(),
        SubscribeRequestFilterTransactions {
            account_include: accounts,
            vote: Some(false),
            ..Default::default()
        },
    );
    let mut live = match stream.subscribe_with_reconnect(&filters, ReconnectOptions::default()) {
        Ok(live) => live,
        Err(error) => return stopped(&error),
    };

    let mut out = std::io::stdout();
    while let Some(event) = live.next().await {
        let line = match event {
            StreamEvent::Update(update) => match update.update_oneof {
                Some(UpdateOneof::Slot(s)) => {
                    json!({ "type": "slot", "slot": s.slot, "parent": s.parent })
                }
                Some(UpdateOneof::Transaction(t)) => {
                    let Some(info) = t.transaction else { continue };
                    json!({
                        "type": "tx",
                        "slot": t.slot,
                        "signature": bs58::encode(&info.signature).into_string(),
                        "ok": info.meta.as_ref().is_none_or(|m| m.err.is_none()),
                        "fee": info.meta.as_ref().map(|m| m.fee),
                    })
                }
                _ => continue,
            },
            // The stream could not replay what it missed: re-read it over RPC (getSignaturesForAddress) if you need it.
            StreamEvent::Reseed { last_slot, .. } => {
                json!({ "type": "reseed", "last_slot": last_slot })
            }
            StreamEvent::Connected { from_slot, .. } => {
                let from = from_slot
                    .map(|s| format!(" from slot {s}"))
                    .unwrap_or_default();
                eprintln!("connected{from}, watching {watching}");
                continue;
            }
            StreamEvent::Retry {
                error, delay_ms, ..
            } => {
                eprintln!("retry in {delay_ms} ms: {error}");
                continue;
            }
            StreamEvent::Stopped(None) => break,
            StreamEvent::Stopped(Some(error)) => return stopped(&error),
        };
        // A reader that went away (| head) ends the program.
        if writeln!(out, "{line}").is_err() {
            break;
        }
    }
    ExitCode::SUCCESS
}

/// A key, plan or request refusal: retrying cannot fix it.
fn stopped(error: &carbium::Error) -> ExitCode {
    let reason = error.reason().map(|r| format!(" {r}")).unwrap_or_default();
    eprintln!("stopped: {}{reason}: {error}", error.kind());
    ExitCode::from(1)
}
