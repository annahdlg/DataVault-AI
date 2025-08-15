;; DataVault AI Contribution Registry Contract
;; Clarity v2 (latest syntax as of 2025)
;; Manages data submissions, hashes, verifiable proofs, metadata, consent tracking, and usage events.
;; Supports oracle integration, admin controls, pausing, versioning, and events for auditability.

;; Constants for errors
(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-INVALID-HASH u101)
(define-constant ERR-INVALID-PROOF u102)
(define-constant ERR-ALREADY-EXISTS u103)
(define-constant ERR-PAUSED u104)
(define-constant ERR-ZERO-ADDRESS u105)
(define-constant ERR-INVALID-METADATA u106)
(define-constant ERR-NO-CONTRIBUTION u107)
(define-constant ERR-INVALID-USAGE u108)
(define-constant ERR-UPGRADE-FAILED u109)
(define-constant ERR-INVALID-VERSION u110)

;; Constants for contract metadata
(define-constant CONTRACT-NAME "DataVault Contribution Registry")
(define-constant CONTRACT-VERSION u1)
(define-constant MAX-METADATA-LEN u1024) ;; Max bytes for metadata
(define-constant HASH-LEN u32) ;; SHA-256 hash length
(define-constant PROOF-MIN-LEN u64) ;; Min bytes for proof

;; Data variables
(define-data-var admin principal tx-sender)
(define-data-var oracle principal tx-sender) ;; Oracle for usage events
(define-data-var paused bool false)
(define-data-var contract-version uint CONTRACT-VERSION)
(define-data-var total-contributions uint u0)
(define-data-var multi-sig-threshold uint u2) ;; For future multi-sig upgrades

;; Maps
(define-map contributions
  { id: uint }
  {
    contributor: principal,
    data-hash: (buff 32),
    metadata: (string-utf8 1024),
    proof: (buff 512),
    timestamp: uint,
    consent-given: bool,
    usage-count: uint,
    last-used-block: uint
  }
)
(define-map contribution-by-hash { data-hash: (buff 32) } { id: uint })
(define-map contributions-by-contributor { contributor: principal } { ids: (list 100 uint) })
(define-map usage-history { contribution-id: uint } { logs: (list 100 { user: principal, block: uint, amount: uint }) })

;; Trait for reward contract integration
(define-trait reward-trait
  (
    (notify-usage (uint uint) (response bool uint))
  )
)

;; Private helpers
(define-private (is-admin)
  (is-eq tx-sender (var-get admin))
)

(define-private (is-oracle)
  (is-eq tx-sender (var-get oracle))
)

(define-private (ensure-not-paused)
  (asserts! (not (var-get paused)) (err ERR-PAUSED))
)

(define-private (validate-hash (hash (buff 32)))
  (asserts! (is-eq (len hash) HASH-LEN) (err ERR-INVALID-HASH))
)

(define-private (validate-proof (proof (buff 512)))
  (asserts! (>= (len proof) PROOF-MIN-LEN) (err ERR-INVALID-PROOF))
)

(define-private (validate-metadata (meta (string-utf8 1024)))
  (asserts! (<= (len meta) MAX-METADATA-LEN) (err ERR-INVALID-METADATA))
)

;; Admin functions
(define-public (transfer-admin (new-admin principal))
  (begin
    (asserts! (is-admin) (err ERR-NOT-AUTHORIZED))
    (asserts! (not (is-eq new-admin 'SP000000000000000000002Q6VF78)) (err ERR-ZERO-ADDRESS))
    (var-set admin new-admin)
    (print { event: "admin-transferred", new-admin: new-admin })
    (ok true)
  )
)

(define-public (set-oracle (new-oracle principal))
  (begin
    (asserts! (is-admin) (err ERR-NOT-AUTHORIZED))
    (asserts! (not (is-eq new-oracle 'SP000000000000000000002Q6VF78)) (err ERR-ZERO-ADDRESS))
    (var-set oracle new-oracle)
    (print { event: "oracle-set", new-oracle: new-oracle })
    (ok true)
  )
)

(define-public (set-paused (pause bool))
  (begin
    (asserts! (is-admin) (err ERR-NOT-AUTHORIZED))
    (var-set paused pause)
    (print { event: "paused-set", pause: pause })
    (ok pause)
  )
)

(define-public (upgrade-version (new-version uint))
  (begin
    (asserts! (is-admin) (err ERR-NOT-AUTHORIZED))
    (asserts! (> new-version (var-get contract-version)) (err ERR-INVALID-VERSION))
    (var-set contract-version new-version)
    (print { event: "version-upgraded", new-version: new-version })
    (ok true)
  )
)

;; Core functions
(define-public (submit-contribution (data-hash (buff 32)) (metadata (string-utf8 1024)) (proof (buff 512)) (consent bool))
  (begin
    (ensure-not-paused)
    (validate-hash data-hash)
    (validate-metadata metadata)
    (validate-proof proof)
    (asserts! (is-none (map-get? contribution-by-hash { data-hash: data-hash })) (err ERR-ALREADY-EXISTS))
    (let ((id (+ (var-get total-contributions) u1)))
      (map-set contributions { id: id }
        {
          contributor: tx-sender,
          data-hash: data-hash,
          metadata: metadata,
          proof: proof,
          timestamp: block-height,
          consent-given: consent,
          usage-count: u0,
          last-used-block: u0
        }
      )
      (map-set contribution-by-hash { data-hash: data-hash } { id: id })
      (map-set contributions-by-contributor { contributor: tx-sender }
        (unwrap! (as-max-len? (append (default-to (list) (map-get? contributions-by-contributor { contributor: tx-sender })) id) u100) (err ERR-UPGRADE-FAILED))
      )
      (var-set total-contributions id)
      (print { event: "contribution-submitted", id: id, contributor: tx-sender, hash: data-hash })
      (ok id)
    )
  )
)

(define-public (revoke-consent (id uint))
  (begin
    (ensure-not-paused)
    (match (map-get? contributions { id: id })
      contrib
      (begin
        (asserts! (is-eq (get contributor contrib) tx-sender) (err ERR-NOT-AUTHORIZED))
        (asserts! (get consent-given contrib) (err ERR-NOT-AUTHORIZED))
        (map-set contributions { id: id } (merge contrib { consent-given: false }))
        (print { event: "consent-revoked", id: id, contributor: tx-sender })
        (ok true)
      )
      (err ERR-NO-CONTRIBUTION)
    )
  )
)

(define-public (record-usage (id uint) (usage-amount uint))
  (begin
    (asserts! (is-oracle) (err ERR-NOT-AUTHORIZED))
    (asserts! (> usage-amount u0) (err ERR-INVALID-USAGE))
    (match (map-get? contributions { id: id })
      contrib
      (begin
        (asserts! (get consent-given contrib) (err ERR-NOT-AUTHORIZED))
        (let ((new-count (+ (get usage-count contrib) u1))
              (new-log (unwrap! (as-max-len? (append (default-to (list) (map-get? usage-history { contribution-id: id }))
                                                     { user: tx-sender, block: block-height, amount: usage-amount }) u100) (err ERR-UPGRADE-FAILED))))
          (map-set contributions { id: id } (merge contrib { usage-count: new-count, last-used-block: block-height }))
          (map-set usage-history { contribution-id: id } { logs: new-log })
          (print { event: "usage-recorded", id: id, amount: usage-amount, block: block-height })
          (ok true)
        )
      )
      (err ERR-NO-CONTRIBUTION)
    )
  )
)

;; Read-only functions
(define-read-only (get-contribution (id uint))
  (ok (map-get? contributions { id: id }))
)

(define-read-only (get-contributions-by-contributor (contributor principal))
  (ok (map-get? contributions-by-contributor { contributor: contributor }))
)

(define-read-only (get-usage-history (id uint))
  (ok (map-get? usage-history { contribution-id: id }))
)

(define-read-only (get-total-contributions)
  (ok (var-get total-contributions))
)

(define-read-only (get-contract-version)
  (ok (var-get contract-version))
)

(define-read-only (get-admin)
  (ok (var-get admin))
)

(define-read-only (get-oracle)
  (ok (var-get oracle))
)

(define-read-only (is-paused)
  (ok (var-get paused))
)

(define-read-only (get-contribution-id-by-hash (hash (buff 32)))
  (ok (map-get? contribution-by-hash { data-hash: hash }))
)

;; Batch submission for efficiency
(define-public (batch-submit-contributions (entries (list 10 { hash: (buff 32), meta: (string-utf8 1024), proof: (buff 512), consent: bool })))
  (begin
    (ensure-not-paused)
    (fold batch-submit-inner entries (ok u0))
  )
)

(define-private (batch-submit-inner
  (entry { hash: (buff 32), meta: (string-utf8 1024), proof: (buff 512), consent: bool })
  (prev (response uint uint)))
  (match prev
    count
    (let ((res (submit-contribution (get hash entry) (get meta entry) (get proof entry) (get consent entry))))
      (match res id (ok (+ count u1)) err (err err))
    )
    err (err err)
  )
)

;; Placeholder for reward contract integration
(define-private (notify-reward (id uint) (amount uint))
  (ok true)
)