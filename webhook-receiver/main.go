// A Carbium webhook receiver. POST /webhooks/carbium checks each delivery's signature over the raw body, answers 200
// at once, then logs one JSON line per transaction. A retry carries the same webhook-id, so a delivery seen before is
// logged as a duplicate and nothing more. Standard library only, plus the webhooks package of carbium-go.
package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	carbium "github.com/carbium-sh/carbium-go"
	"github.com/carbium-sh/carbium-go/webhooks"
)

const (
	path    = "/webhooks/carbium"
	maxBody = 256 << 10 // Carbium sends a body over 64 KiB in its short form, so 256 KiB leaves room
	keep    = 10000     // webhook-ids remembered for the duplicate check; a restart forgets them
)

var out = log.New(os.Stdout, "", 0)

func main() {
	loadDotEnv(".env")
	secret := os.Getenv("CARBIUM_WEBHOOK_SECRET")
	if secret == "" {
		fmt.Fprintln(os.Stderr, "set CARBIUM_WEBHOOK_SECRET to the webhook's whsec_ secret, shown once when you created it")
		os.Exit(2)
	}
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	mux := http.NewServeMux()
	mux.Handle("POST "+path, &receiver{secret: secret, seen: map[string]bool{}}) // any other method gets 405
	ln, err := net.Listen("tcp", ":"+port)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	fmt.Printf("listening on :%d, POST %s\n", ln.Addr().(*net.TCPAddr).Port, path)
	server := &http.Server{Handler: mux, ReadHeaderTimeout: 10 * time.Second, ReadTimeout: 30 * time.Second}
	if err := server.Serve(ln); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

type receiver struct {
	secret string
	mu     sync.Mutex
	seen   map[string]bool
	order  []string
}

func (r *receiver) ServeHTTP(w http.ResponseWriter, req *http.Request) {
	body, err := io.ReadAll(http.MaxBytesReader(w, req.Body, maxBody))
	var tooBig *http.MaxBytesError
	if errors.As(err, &tooBig) {
		http.Error(w, "the body is over 256 KiB", http.StatusRequestEntityTooLarge)
		return
	} else if err != nil {
		http.Error(w, "the body could not be read", http.StatusBadRequest)
		return
	}
	// The raw bytes as they arrived: a body parsed and encoded again does not verify.
	events, err := webhooks.Verify(body, req.Header, r.secret, nil)
	if err != nil {
		reason := "refused"
		var e *carbium.Error
		if errors.As(err, &e) {
			reason = e.Reason
		}
		emit(map[string]any{"refused": reason})
		http.Error(w, reason, http.StatusUnauthorized)
		return
	}
	// Carbium counts a 2xx within 15 s as delivered: answer first, then do the work.
	w.WriteHeader(http.StatusOK)
	_ = http.NewResponseController(w).Flush()
	id := req.Header.Get("webhook-id")
	if !r.first(id) {
		emit(map[string]any{"webhookId": id, "duplicate": true})
		return
	}
	for _, e := range events {
		emit(summary(id, e))
	}
}

// first reports whether a webhook-id is new, and remembers the last `keep` of them.
func (r *receiver) first(id string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.seen[id] {
		return false
	}
	if len(r.order) == keep {
		delete(r.seen, r.order[0])
		r.order = r.order[1:]
	}
	r.seen[id] = true
	r.order = append(r.order, id)
	return true
}

// summary is one event as a log line. The full form holds the transaction as getTransaction returns it; the short
// form (a body over 64 KiB) and the test event carry the signature and the error at the top level.
func summary(id string, e webhooks.Event) map[string]any {
	signature, failed := e.Signature, e.Err != nil
	if e.Transaction != nil {
		var tx struct {
			Signatures []string `json:"signatures"`
		}
		var meta struct {
			Err json.RawMessage `json:"err"`
		}
		_ = json.Unmarshal(e.Transaction, &tx)
		_ = json.Unmarshal(e.Meta, &meta)
		if len(tx.Signatures) > 0 {
			signature = tx.Signatures[0]
		}
		failed = len(meta.Err) > 0 && string(meta.Err) != "null"
	}
	return map[string]any{"webhookId": id, "slot": e.Slot, "blockTime": e.BlockTime, "signature": signature, "ok": !failed, "test": e.Test, "truncated": e.Truncated}
}

func emit(v map[string]any) {
	line, _ := json.Marshal(v)
	out.Println(string(line))
}

// loadDotEnv sets each NAME=value line of .env (git-ignored) that the environment leaves empty.
func loadDotEnv(name string) {
	b, err := os.ReadFile(name)
	if err != nil {
		return
	}
	for _, line := range strings.Split(string(b), "\n") {
		key, value, ok := strings.Cut(strings.TrimSpace(line), "=")
		key = strings.TrimSpace(key)
		if ok && key != "" && !strings.HasPrefix(key, "#") && os.Getenv(key) == "" {
			os.Setenv(key, strings.Trim(strings.TrimSpace(value), `"'`))
		}
	}
}
