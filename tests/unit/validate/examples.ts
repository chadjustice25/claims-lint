// The two rules files of DESIGN.md 1.8 (Jane Doe) and 1.9 (Wrenfield), copied verbatim.

export const JANE_DOE = String.raw`
schema: claims-lint/v1
ledger:
  path: LEDGER.md
  key_column: Claim
  hash_columns: [Status, Permitted, Forbidden]
defaults:
  case: insensitive
  near_words: 8
  require_window: paragraph
  newline_is_boundary: false

rules:
  - id: JD-001
    type: forbid
    severity: error
    status: approved
    message: "Superlatives the ledger does not support."
    source:
      kind: external
      ref: "LEDGER.md, section Words she never uses"
    approved: { by: "Jane Doe", date: "2026-10-25" }
    terms: ["single-handedly", "best-in-class", "world-class"]
    fixtures:
      must_fail:
        - text: "I single-handedly rebuilt the reporting stack."
          reason: 'JD-001 forbidden term "single-handedly"'
        - text: "We shipped a best-in-class pipeline."
          reason: 'JD-001 forbidden term "best-in-class"'
        - text: "A world-class data team."
          reason: 'JD-001 forbidden term "world-class"'
      must_pass:
        - text: "I rebuilt the reporting stack with two colleagues."
    known_limits:
      - limit: L8
        text: "A wоrld-class data team."      # Cyrillic o
        expect: pass
      - limit: L4
        text: "I rebuilt the reporting stack by myself."
        expect: pass

  - id: JD-002
    type: require_with
    severity: error
    status: approved
    message: "A Larkspur résumé header names the staffing vendor."
    source:
      kind: ledger_row
      row: "Larkspur Analytics"
      hashes: { Status: "sha256:<...>", Permitted: "sha256:<...>", Forbidden: "sha256:<...>" }
    approved: { by: "Jane Doe", date: "2026-10-25" }
    when: ["Larkspur"]
    with:
      - ["Quillon Talent"]
    window: line
    lines: { only: [dated] }
    fixtures:
      must_fail:
        - text: "Larkspur Analytics, Senior Data Engineer, 05/2019 - 03/2023"
          reason: 'JD-002 "Larkspur" without "Quillon Talent" in the same line'
        - text: "Larkspur Analytics, Senior Data Engineer, 05/2019 - 03/2023\nContract role, placed through Quillon Talent."   # same segment, different line
          reason: 'JD-002 "Larkspur" without "Quillon Talent" in the same line'
        - text: "Larkspur Analytics, Senior Data Engineer, 05/2019 - 03/2023\n- Placed by Quillon Talent."
          reason: 'JD-002 "Larkspur" without "Quillon Talent" in the same line'
      must_pass:
        - text: "Larkspur Analytics (Quillon Talent), Senior Data Engineer, 05/2019 - 03/2023"
        - text: "I rebuilt the reporting stack at Larkspur Analytics."   # prose, not a header

  - id: JD-003
    type: ceiling
    severity: error
    status: approved
    message: "Mentoring ceiling is five, stated as a range."
    source:
      kind: ledger_row
      row: "Mentoring"
      hashes: { Status: "sha256:<...>", Permitted: "sha256:<...>", Forbidden: "sha256:<...>" }
    approved: { by: "Jane Doe", date: "2026-10-25" }
    nouns: ["engineers", "engineer", "developers"]
    max: 5
    gap_words: 2
    near: { terms: ["mentored", "mentoring", "mentor"], words: 3 }
    bare_upper_bound: advisory
    fixtures:
      must_fail:
        - text: "Mentored 6 engineers."
          reason: 'JD-003 6 exceeds ceiling 5 in "6 engineers"'
        - text: "Mentored six junior engineers."
          reason: 'JD-003 6 exceeds ceiling 5 in "six junior engineers"'
        - text: "Mentored 5+ engineers."
          reason: 'JD-003 5+ exceeds ceiling 5 in "5+ engineers"'
        - text: "Mentored 3-12 developers."
          reason: 'JD-003 12 exceeds ceiling 5 in "3-12 developers"'
        - text: "Mentoring a 6-engineer team."              # number inside a hyphenated word
          reason: 'JD-003 6 exceeds ceiling 5 in "6-engineer"'
        - text: "A mentor to 7 engineers."
          reason: 'JD-003 7 exceeds ceiling 5 in "7 engineers"'
        - text: "Mentored five engineers."
          reason: 'JD-003 upper bound 5 stated without a range in "five engineers"'
          severity: advisory
        - text: "Mentored w1 w2 w3 6 engineers."          # boundary: exactly 3 words between
          reason: 'JD-003 6 exceeds ceiling 5 in "6 engineers"'
      must_pass:
        - text: "Mentored three to five engineers."
        - text: "Mentored 3-5 engineers."
        - text: "Larkspur had 400 engineers."              # no context term
        - text: "Mentored w1 w2 w3 w4 6 engineers."       # boundary: 4 words between
    known_limits:
      - limit: L5
        text: "Mentored many engineers."
        expect: pass
      - limit: L9
        text: "Mentored seis engineers."
        expect: pass

  - id: JD-004
    type: forbid
    severity: error
    status: approved
    message: "Spanish is conversational."
    source:
      kind: ledger_row
      row: "Spanish"
      hashes: { Status: "sha256:<...>", Permitted: "sha256:<...>", Forbidden: "sha256:<...>" }
    approved: { by: "Jane Doe", date: "2026-10-25" }
    terms: ["fluent", "bilingual", "native"]
    near: { terms: ["Spanish"], words: 6 }
    allow:
      - id: JD-004-A1
        terms: ["native English speaker"]
        against: ["Spanish"]
        reason: "The Spanish row permits stating English as her native language."
        fixture: "Native English speaker with conversational Spanish."
    fixtures:
      must_fail:
        - text: "Fluent in Spanish."
          reason: 'JD-004 "Fluent" near "Spanish" (distance 1, limit 6)'
        - text: "Bilingual (English and Spanish)."
          reason: 'JD-004 "Bilingual" near "Spanish" (distance 2, limit 6)'
        - text: "Spanish (native)."
          reason: 'JD-004 "native" near "Spanish" (distance 0, limit 6)'
        - text: "Fluent, e.g. in Spanish."                 # abbreviation does not end the segment
          reason: 'JD-004 "Fluent" near "Spanish" (distance 2, limit 6)'
        - text: "Fluent w1 w2 w3 w4 w5 w6 Spanish."
          reason: 'JD-004 "Fluent" near "Spanish" (distance 6, limit 6)'
      must_pass:
        - text: "Conversational Spanish."
        - text: "I am fluent in Python. My Spanish is conversational."
        - text: "Fluent w1 w2 w3 w4 w5 w6 w7 Spanish."
    known_limits:
      - limit: L2
        text: "I am not fluent in Spanish."
        expect: fail
      - limit: L3
        text: "I speak Spanish. I am fluent."
        expect: pass

  - id: JD-007
    type: forbid
    severity: advisory
    status: approved
    case: sensitive
    message: "Her title was Senior Data Engineer."
    source:
      kind: ledger_row
      row: "Job titles"
      hashes: { Status: "sha256:<...>", Permitted: "sha256:<...>", Forbidden: "sha256:<...>" }
    approved: { by: "Jane Doe", date: "2026-10-25" }
    terms: ["Director"]
    fixtures:
      must_fail:
        - text: "Director of Data, Larkspur Analytics."
          reason: 'JD-007 forbidden term "Director"'
      must_pass:
        - text: "I reported to the director of analytics."
    known_limits:
      - limit: L1
        text: "Chief Data Officer, Larkspur Analytics."   # false, but no rule covers it
        expect: pass
`;

export const WRENFIELD = String.raw`
schema: claims-lint/v1
ledger:
  path: LEDGER.md
  key_column: Claim
  hash_columns: [Status, Permitted, Forbidden]
defaults:
  case: insensitive
  near_words: 8
  require_window: paragraph
  newline_is_boundary: false

rules:
  - id: WL-001
    type: forbid
    severity: error
    status: approved
    message: "The AQ-2 makes no medical claims."
    source:
      kind: ledger_row
      row: "Medical use"
      hashes: { Status: "sha256:<...>", Permitted: "sha256:<...>", Forbidden: "sha256:<...>" }
    approved: { by: "Wrenfield product team", date: "2026-11-01" }
    terms: ["clinically proven", "medical-grade", "diagnoses"]
    fixtures:
      must_fail:
        - text: "Clinically proven to clean your air."
          reason: 'WL-001 forbidden term "Clinically proven"'
        - text: "A medical-grade sensor in a pocket-sized case."
          reason: 'WL-001 forbidden term "medical-grade"'
        - text: "The AQ-2 diagnoses poor ventilation."
          reason: 'WL-001 forbidden term "diagnoses"'
      must_pass:
        - text: "Built for home air-quality monitoring."

  - id: WL-002
    type: ceiling
    severity: error
    status: approved
    message: "Battery life is up to 12 hours."
    source:
      kind: ledger_row
      row: "Battery life"
      hashes: { Status: "sha256:<...>", Permitted: "sha256:<...>", Forbidden: "sha256:<...>" }
    approved: { by: "Wrenfield product team", date: "2026-11-01" }
    nouns: ["hours", "hour"]
    max: 12
    gap_words: 2
    near: { terms: ["battery"], words: 4 }
    bare_upper_bound: ignore            # the ledger permits "up to 12 hours"
    fixtures:
      must_fail:
        - text: "Up to 13 hours of battery life."
          reason: 'WL-002 13 exceeds ceiling 12 in "Up to 13 hours"'
        - text: "Battery lasts 12+ hours."
          reason: 'WL-002 12+ exceeds ceiling 12 in "12+ hours"'
        - text: "A fourteen-hour battery."            # number inside a hyphenated word
          reason: 'WL-002 14 exceeds ceiling 12 in "fourteen-hour"'
        - text: "Battery w1 w2 w3 w4 14 hours."       # boundary: exactly 4 words between
          reason: 'WL-002 14 exceeds ceiling 12 in "14 hours"'
        - text: "Battery lasts 12.5 hours."            # a decimal just over the ceiling
          reason: 'WL-002 12.5 exceeds ceiling 12 in "12.5 hours"'
      must_pass:
        - text: "Up to 12 hours of battery life."
        - text: "Ships within 48 hours."              # no context term
        - text: "Battery w1 w2 w3 w4 w5 14 hours."    # boundary: 5 words between
    known_limits:
      - limit: L5
        text: "All-day battery life."
        expect: pass

  - id: WL-003
    type: forbid
    severity: error
    status: approved
    message: "The AQ-2 is splash resistant (IP54), not waterproof."
    source:
      kind: ledger_row
      row: "Water resistance"
      hashes: { Status: "sha256:<...>", Permitted: "sha256:<...>", Forbidden: "sha256:<...>" }
    approved: { by: "Wrenfield product team", date: "2026-11-01" }
    terms: ["waterproof"]
    allow:
      - id: WL-003-A1
        terms: ["not waterproof"]
        reason: "The ledger permits saying the AQ-2 is not waterproof."
        fixture: "Splash resistant (IP54), not waterproof."
    fixtures:
      must_fail:
        - text: "A waterproof case for the garden."
          reason: 'WL-003 forbidden term "waterproof"'
        - text: "Not waterproof? It is waterproof enough."   # the allow masks only the first
          reason: 'WL-003 forbidden term "waterproof"'
      must_pass:
        - text: "Splash resistant (IP54)."
    known_limits:
      - limit: L2
        text: "It is not fully waterproof."           # a negation the allow phrase does not cover
        expect: fail

  - id: WL-004
    type: require_with
    severity: error
    status: approved
    message: "UL certification is pending, and every mention says so."
    source:
      kind: ledger_row
      row: "UL certification"
      hashes: { Status: "sha256:<...>", Permitted: "sha256:<...>", Forbidden: "sha256:<...>" }
    approved: { by: "Wrenfield product team", date: "2026-11-01" }
    when: ["UL"]
    with:
      - ["pending"]
    window: segment
    fixtures:
      must_fail:
        - text: "UL certified for home use."
          reason: 'WL-004 "UL" without "pending" in the same segment'
        - text: "UL listed. Certification pending."   # qualifier in the next segment
          reason: 'WL-004 "UL" without "pending" in the same segment'
      must_pass:
        - text: "UL certification pending."
        - text: "Pending: UL certification."

  - id: WL-005
    type: ceiling
    severity: error
    status: approved
    message: "Power saving over the AQ-1 is up to 30%."
    source:
      kind: ledger_row
      row: "Power use"
      hashes: { Status: "sha256:<...>", Permitted: "sha256:<...>", Forbidden: "sha256:<...>" }
    approved: { by: "Wrenfield product team", date: "2026-11-01" }
    nouns: ["%", "percent", "per cent"]
    max: 30
    gap_words: 0
    near: { terms: ["power"], words: 3 }
    bare_upper_bound: ignore
    fixtures:
      must_fail:
        - text: "Uses 35% less power than the AQ-1."
          reason: 'WL-005 35 exceeds ceiling 30 in "35%"'
        - text: "Power use down 30.5 percent."         # a decimal just over the ceiling
          reason: 'WL-005 30.5 exceeds ceiling 30 in "30.5 percent"'
        - text: "31 per cent less power."
          reason: 'WL-005 31 exceeds ceiling 30 in "31 per cent"'
        - text: "Power w1 w2 w3 32% lower."              # boundary: exactly 3 words between
          reason: 'WL-005 32 exceeds ceiling 30 in "32%"'
      must_pass:
        - text: "Up to 30% less power than the AQ-1."
        - text: "Power w1 w2 w3 w4 32% lower."           # boundary: 4 words between
        - text: "Sold in 40% more stores."               # no context term
`;
