#!/usr/bin/env python3
"""Build per-day reading files from the parsed plan + public-domain USFX Bibles.

Usage:
  python3 -I tools/build_days.py <plan.json> <eng-bsb.usfx.xml> <eng-web.usfx.xml> <out_dir>

Sources (github.com/seven1m/open-bibles, both public domain):
  - Berean Standard Bible (BSB): the 66 books in the Protestant canon
  - World English Bible (WEB): Tobit, Judith, Wisdom, Sirach, Baruch, 1-2 Maccabees,
    plus the Greek parts of Esther (Vulgate ch. 10:4-16) and Daniel (3:24-90, 13, 14)

Output:
  <out_dir>/plan.json        compact plan index (day, period, readings, stats)
  <out_dir>/days/NNN.json    text for each day

Block format inside each reading (compact arrays to keep files small):
  ["c", "Genesis 1"]                 chapter marker
  ["h", "The Creation"]              section heading
  ["d", "A Psalm of David."]         psalm superscription
  ["p", [[v, text], ...]]            prose paragraph; v is a verse number or null (continuation)
  ["q", level, [[v, text], ...]]     poetry line with indent level 1..3
  ["b"]                              stanza break
"""
import json, os, re, sys
from html import unescape

plan_path, bsb_path, web_path, out_dir = sys.argv[1:5]

BOOKS = {
    "Genesis": "GEN", "Exodus": "EXO", "Leviticus": "LEV", "Numbers": "NUM", "Deuteronomy": "DEU",
    "Joshua": "JOS", "Judges": "JDG", "Ruth": "RUT", "1 Samuel": "1SA", "2 Samuel": "2SA",
    "1 Kings": "1KI", "2 Kings": "2KI", "1 Chronicles": "1CH", "2 Chronicles": "2CH", "Ezra": "EZR",
    "Nehemiah": "NEH", "Tobit": "TOB", "Judith": "JDT", "Esther": "EST", "1 Maccabees": "1MA",
    "2 Maccabees": "2MA", "Job": "JOB", "Psalm": "PSA", "Psalms": "PSA", "Proverbs": "PRO",
    "Ecclesiastes": "ECC", "Song of Solomon": "SNG", "Wisdom": "WIS", "Sirach": "SIR",
    "Isaiah": "ISA", "Jeremiah": "JER", "Lamentations": "LAM", "Baruch": "BAR", "Ezekiel": "EZK",
    "Daniel": "DAN", "Hosea": "HOS", "Joel": "JOL", "Amos": "AMO", "Obadiah": "OBA", "Jonah": "JON",
    "Micah": "MIC", "Nahum": "NAM", "Habakkuk": "HAB", "Zephaniah": "ZEP", "Haggai": "HAG",
    "Zechariah": "ZEC", "Malachi": "MAL", "Matthew": "MAT", "Mark": "MRK", "Luke": "LUK",
    "John": "JHN", "Acts": "ACT", "Romans": "ROM", "1 Corinthians": "1CO", "2 Corinthians": "2CO",
    "Galatians": "GAL", "Ephesians": "EPH", "Philippians": "PHP", "Colossians": "COL",
    "1 Thessalonians": "1TH", "2 Thessalonians": "2TH", "1 Timothy": "1TI", "2 Timothy": "2TI",
    "Titus": "TIT", "Philemon": "PHM", "Hebrews": "HEB", "James": "JAS", "1 Peter": "1PE",
    "2 Peter": "2PE", "1 John": "1JN", "2 John": "2JN", "3 John": "3JN", "Jude": "JUD",
    "Revelation": "REV",
}
WEB_ONLY = {"TOB", "JDT", "1MA", "2MA", "WIS", "SIR", "BAR"}
# The 14 narrative books of the Great Adventure timeline (bold in the plan PDF)
NARRATIVE = {"GEN", "EXO", "NUM", "JOS", "JDG", "1SA", "2SA", "1KI", "2KI", "EZR", "NEH", "1MA", "LUK", "ACT"}
ONE_CHAPTER = {"OBA", "PHM", "2JN", "3JN", "JUD"}

# ---------------------------------------------------------------- USFX parsing

TOKEN = re.compile(r"<(/?)([a-zA-Z0-9]+)([^>]*?)(/?)>|([^<]+)", re.S)
ATTR = re.compile(r'(\w+)="([^"]*)"')
SKIP = {"f", "x", "fe", "toc", "id", "h", "ide", "cl", "fig", "rem", "vp"}  # drop element + contents


def parse_usfx(path, wanted=None):
    """Return {book: {chapter: [blocks]}} with verse-tagged segments."""
    src = open(path, encoding="utf-8").read()
    books = {}
    for bm in re.finditer(r'<book id="([A-Z0-9]+)">(.*?)</book>', src, re.S):
        bid = bm.group(1)
        if wanted and bid not in wanted:
            continue
        books[bid] = parse_book(bm.group(2), bid)
    return books


def parse_book(xml, bid):
    chapters, ch = {}, 0
    blocks = []          # current chapter blocks
    cur = None           # current open block: ["p", segs] or ["q", lvl, segs] or ["h"/"d", text]
    verse = None         # verse number to attach to the next text segment
    skip_depth = 0
    intro = []           # book intro paragraphs before chapter 1 (Sirach prologue)
    stack = []

    def segs():
        return cur[-1] if cur and cur[0] in ("p", "q") else None

    def add_text(t):
        nonlocal verse
        t = unescape(t).replace("\u2003", " ")
        t = re.sub(r"\s+", " ", t)
        if not t.strip() and verse is None:
            s = segs()
            if s and s[-1][1] and not s[-1][1].endswith(" "):
                s[-1][1] += " "
            return
        if cur is None:
            return
        if cur[0] in ("h", "d", "ip"):
            cur[1] += t
            return
        s = cur[-1]
        if verse is not None or not s:
            s.append([verse, t.lstrip() if verse is not None else t])
            verse = None
        else:
            s[-1][1] += t

    def close():
        nonlocal cur
        if cur is None:
            return
        if cur[0] in ("h", "d", "ip"):
            cur[1] = cur[1].strip()
            if cur[1]:
                (blocks if ch else intro).append(cur)
        else:
            s = cur[-1]
            for seg in s:
                seg[1] = re.sub(r"\s+", " ", seg[1])
            s[:] = [seg for seg in s if seg[1].strip() or seg[0] is not None]
            if s:
                s[-1][1] = s[-1][1].rstrip()
                if s[0][1]:
                    s[0][1] = s[0][1].lstrip()
                blocks.append(cur)
        cur = None

    for m in TOKEN.finditer(xml):
        closing, tag, attrs, selfclose, text = m.groups()
        if text is not None:
            if skip_depth == 0:
                add_text(text)
            continue
        a = dict(ATTR.findall(attrs or ""))
        if skip_depth:
            if tag in SKIP and not selfclose:
                skip_depth += -1 if closing else 1
            continue
        if tag in SKIP and not closing:
            if not selfclose:
                skip_depth = 1
            continue
        if closing:
            if tag in ("p", "q", "s", "d"):
                close()
            continue
        if tag == "c":
            close()
            if ch:
                chapters[ch] = blocks
            ch = int(re.match(r"\d+", a["id"]).group())
            blocks = []
        elif tag == "v":
            verse = int(re.match(r"\d+", a["id"]).group())
            if cur is None or cur[0] not in ("p", "q"):
                close()
                cur = ["p", []]
        elif tag == "s":
            close()
            cur = ["h", ""]
        elif tag == "d":
            close()
            cur = ["d", ""]
        elif tag == "q":
            close()
            lvl = int(a.get("level", re.sub(r"\D", "", a.get("style", "q1")) or 1))
            cur = ["q", min(lvl, 3), []]
        elif tag == "p":
            close()
            style = a.get("style") or a.get("sfm") or "p"
            if style in ("mt", "mt1", "mt2", "r", "ms", "mr", "is", "imt", "cls") or a.get("sfm") in ("mt", "r", "is", "imt"):
                cur = ["h", ""]  # will be discarded below if not wanted
                cur.append("drop")
            elif a.get("sfm") == "ip":
                cur = ["ip", ""]
            elif style.startswith("q"):
                cur = ["q", int(re.sub(r"\D", "", style) or 1), []]
            else:
                cur = ["p", []]
        elif tag == "b" and selfclose:
            close()
            if blocks and blocks[-1] != ["b"]:
                blocks.append(["b"])
    close()
    if ch:
        chapters[ch] = blocks
    # drop title/cross-ref pseudo blocks
    for c in chapters:
        chapters[c] = [b for b in chapters[c] if not (b[0] == "h" and len(b) > 2)]
        while chapters[c] and chapters[c][-1] == ["b"]:
            chapters[c].pop()
    chapters["intro"] = [b for b in intro if not (b[0] == "h" and len(b) > 2)]
    return chapters


print("parsing BSB…")
BSB = parse_usfx(bsb_path)
print("parsing WEB…")
WEB = parse_usfx(web_path, wanted=WEB_ONLY | {"ESG", "S3Y", "SUS", "BEL", "LJE"})

# ---------------------------------------------------------------- helpers


def verse_slice(blocks, v_from=None, v_to=None):
    """Keep only segments whose verse is within [v_from, v_to]; headings travel with following text."""
    if v_from is None and v_to is None:
        return list(blocks)
    lo, hi = v_from or 0, v_to or 10**6
    out, cur_v, pending = [], 0, []
    for b in blocks:
        if b[0] in ("h", "d", "b"):
            pending.append(b)
            continue
        keep = []
        for v, t in b[-1]:
            if v is not None:
                cur_v = v
            if lo <= cur_v <= hi:
                keep.append([v, t])
        if keep:
            out.extend(p for p in pending if out or p[0] != "b")
            pending = []
            out.append(b[:-1] + [keep])
        elif cur_v < lo:
            pending = []
        elif cur_v > hi:
            break
    return out


def plain_blocks(text, as_poetry=False):
    """Turn a run of plain WEB text (from Esther additions) into paragraph blocks."""
    paras = [p.strip() for p in re.split(r"\n\s*\n", text) if p.strip()]
    return [["p", [[None, re.sub(r"\s+", " ", p)]]] for p in paras]


def esg_additions():
    """Pull the Greek additions out of WEB's Greek Esther (they sit in [brackets] there)."""
    src = open(web_path, encoding="utf-8").read()
    i = src.find('<book id="ESG"')
    t = src[i:src.find("</book>", i)]
    t = re.sub(r"<f .*?</f>|<x .*?</x>", "", t, flags=re.S)
    t = re.sub(r"</p>\s*<p[^>]*>", "\n\n", t)
    t = unescape(re.sub(r"<(?!c )[^>]+>", "", t))
    found = {}
    for m in re.finditer(r"\[(.*?)\]", t, re.S):
        pre = t[: m.start()]
        cs = re.findall(r'<c id="(\d+)"', pre)
        if cs:
            found[int(cs[-1])] = m.group(1).strip()
    A, B, C, E, F = found[1], found[3], found[4], found[8], found[10]
    # A = Mordecai's dream (Vulg. 11:2-12) + the eunuchs' plot (Vulg. 12:1-6)
    a_split = re.search(r"\n\s*\n(?=[^\n]*(Gabatha|Gabbatha|Bagatha|chamberlains|eunuchs))", A)
    if not a_split:
        a_split = re.search(r"\n\s*\n", A)
    A1, A2 = A[: a_split.start()], A[a_split.start():]
    # C = Mordecai's prayer (Vulg. 13:8-18) + Esther's prayer (Vulg. 14)
    c_split = re.search(r"(?=And queen Esther)", C)
    C1, C2 = C[: c_split.start()], C[c_split.start():]
    return {"A1": A1, "A2": A2, "B": B, "C1": C1, "C2": C2, "E": E, "F": F}


ADD = esg_additions()


def tagged(blocks, src):
    return {"src": src, "blocks": blocks}


def chapter(book, c, vf=None, vt=None):
    """Return a list of (translation, blocks) parts for a chapter in the plan's (Catholic) numbering."""
    if book in WEB_ONLY:
        if book == "BAR" and c == 6:
            return [("WEB", [["c", "Baruch 6"], ["h", "The Letter of Jeremiah"]] + verse_slice(WEB["LJE"][6], vf, vt))]
        pre = [["h", "Prologue"]] + WEB["SIR"]["intro"] if book == "SIR" and c == 1 and vf is None else []
        pre = [["p", [[None, b[1]]]] if b[0] == "ip" else b for b in pre]
        name = {v: k for k, v in BOOKS.items()}[book]
        return [("WEB", [["c", f"{name} {c}"]] + pre + verse_slice(WEB[book][c], vf, vt))]
    if book == "EST":
        name = "Esther"
        greek = {
            10: [("BSB", verse_slice(BSB["EST"][10])), ("WEB", [["h", "Mordecai’s Dream Explained"]] + plain_blocks(ADD["F"]))],
            11: [("WEB", [["h", "Mordecai’s Dream"]] + plain_blocks(ADD["A1"]))],
            12: [("WEB", [["h", "A Plot Against the King"]] + plain_blocks(ADD["A2"]))],
            13: [("WEB", [["h", "The King’s Decree Against the Jews"]] + plain_blocks(ADD["B"])),
                 ("WEB", [["h", "The Prayer of Mordecai"]] + plain_blocks(ADD["C1"]))],
            14: [("WEB", [["h", "The Prayer of Esther"]] + plain_blocks(ADD["C2"]))],
            15: [("WEB", [["h", "Esther Appears Before the King"]] + verse_slice(WEB["ESG"][5], 1, 2)),
                 ("BSB", verse_slice(BSB["EST"][5], 3, None))],
            16: [("WEB", [["h", "The King’s Decree for the Jews"]] + plain_blocks(ADD["E"]))],
        }
        parts = greek.get(c) or [("BSB", verse_slice(BSB["EST"][c], vf, vt))]
        parts[0] = (parts[0][0], [["c", f"{name} {c}"]] + parts[0][1])
        return parts
    if book == "DAN" and c in (3, 13, 14):
        if c == 3:
            return [("BSB", [["c", "Daniel 3"]] + verse_slice(BSB["DAN"][3], 1, 23)),
                    ("WEB", [["h", "The Song of the Three Young Men"]] + verse_slice(WEB["S3Y"][1])),
                    ("BSB", verse_slice(BSB["DAN"][3], 24, None))]
        key = "SUS" if c == 13 else "BEL"
        title = "Susanna" if c == 13 else "Bel and the Dragon"
        return [("WEB", [["c", f"Daniel {c}"], ["h", title]] + verse_slice(WEB[key][1]))]
    name = {v: k for k, v in BOOKS.items() if k != "Psalms"}[book]
    label = f"{name} {c}" if book not in ONE_CHAPTER else name
    if book == "PSA":
        label = f"Psalm {c}"
    return [("BSB", [["c", label]] + verse_slice(BSB[book][c], vf, vt))]


def parse_ref(ref):
    """'Genesis 1-2' / 'Psalm 119:1-88' / 'Esther 15, 6-7' / '2 John, 3 John' -> [(book, ch, vf, vt), ...]"""
    out = []
    ref = re.sub(r":\s+", ":", ref.strip())
    for part in [p.strip() for p in ref.split(",") if p.strip()]:
        m = re.match(r"^((?:[1-3] )?[A-Za-z ]+?)\s*(\d.*)?$", part)
        name, rng = (m.group(1).strip(), (m.group(2) or "").strip()) if m else ("", part)
        if name in BOOKS:
            book = BOOKS[name]
        elif out:  # bare chapter list like 'Esther 15, 6-7' -> name carries over
            book, rng = out[-1][0], part
        else:
            raise ValueError(f"unknown book in {ref!r}")
        if not rng:
            out.append((book, 1, None, None))
            continue
        m = re.match(r"^(\d+)(?::(\d+))?(?:-(\d+)(?::(\d+))?)?$", rng)
        c1, v1, x, v2 = m.groups()
        c1 = int(c1)
        if v1 and x and not v2 and int(x) < int(v1):  # 'Luke 22:39-24' = 22:39 through chapter 24
            for c in range(c1, int(x) + 1):
                out.append((book, c, int(v1) if c == c1 else None, None))
            continue
        if v1:  # verse range within (or across) chapters
            if v2:  # c1:v1-c2:v2
                c2 = int(x)
                for c in range(c1, c2 + 1):
                    out.append((book, c, int(v1) if c == c1 else None, int(v2) if c == c2 else None))
            else:
                out.append((book, c1, int(v1), int(x) if x else int(v1)))
        else:
            for c in range(c1, int(x or c1) + 1):
                out.append((book, c, None, None))
    return out


def split_long(blocks):
    """Break very long unnumbered runs (Esther additions, Sirach prologue) into sentence segments
    so the app can paginate them across cards."""
    for b in blocks:
        if b[0] != "p":
            continue
        segs = []
        for v, t in b[-1]:
            if len(t) > 300:
                parts = []
                for piece in re.split(r"(?<=[.;:!?,”’])\s+", t):
                    if parts and len(parts[-1]) + len(piece) < 260:
                        parts[-1] += " " + piece
                    else:
                        parts.append(piece)
                segs.extend([v if i == 0 else None, x + " "] for i, x in enumerate(parts) if x)
                segs[-1][1] = segs[-1][1].rstrip()
            else:
                segs.append([v, t])
        b[-1] = segs
    return blocks


def count_words(blocks):
    n = 0
    for b in blocks:
        if b[0] in ("p", "q"):
            n += sum(len(t.split()) for _, t in b[-1])
    return n


def headings(blocks):
    return [b[1] for b in blocks if b[0] == "h"]


def recall_hint(readings):
    """Cues for the 'Flashback' recall cards: section headings, or the opening line if a book has none."""
    first = readings[0]
    if first["heads"]:
        return first["heads"][:6]
    for p in first["parts"]:
        for b in p["blocks"]:
            if b[0] in ("p", "q"):
                text = " ".join(t for _, t in b[-1])
                cut = text[:140].rsplit(" ", 1)[0] if len(text) > 140 else text
                return ["“" + cut.strip(" ,;:") + "…”"]
    return []


# ---------------------------------------------------------------- build

plan = json.load(open(plan_path, encoding="utf-8"))
os.makedirs(os.path.join(out_dir, "days"), exist_ok=True)
index = []
problems = []
for d in plan:
    readings = []
    for i, ref in enumerate(d["readings"]):
        refs = parse_ref(ref)
        parts = []
        for book, c, vf, vt in refs:
            try:
                parts.extend(chapter(book, c, vf, vt))
            except KeyError as e:
                problems.append(f"day {d['day']}: {ref} ({book} {c}) missing {e}")
        # merge adjacent parts from the same translation
        merged = []
        for src, blocks in parts:
            blocks = split_long(blocks)
            if merged and merged[-1]["src"] == src:
                merged[-1]["blocks"].extend(blocks)
            else:
                merged.append({"src": src, "blocks": blocks})
        all_blocks = [b for p in merged for b in p["blocks"]]
        if count_words(all_blocks) == 0:
            problems.append(f"day {d['day']}: {ref} produced no text")
        kind = "prayer" if refs[0][0] in ("PSA",) else "wisdom" if refs[0][0] in ("PRO", "SNG") else \
            "narrative" if refs[0][0] in NARRATIVE and i == 0 else "gospel" if refs[0][0] in ("MAT", "MRK", "LUK", "JHN") else "reading"
        if refs[0][0] == "LUK":
            kind = "narrative"
        readings.append({
            "ref": ref.replace(": ", ":"),
            "kind": kind,
            "words": count_words(all_blocks),
            "heads": headings(all_blocks)[:12],
            "parts": merged,
        })
    words = sum(r["words"] for r in readings)
    json.dump({"day": d["day"], "readings": readings},
              open(os.path.join(out_dir, "days", f"{d['day']:03d}.json"), "w", encoding="utf-8"),
              ensure_ascii=False, separators=(",", ":"))
    index.append({
        "d": d["day"], "p": d["period"],
        "r": [{"ref": r["ref"], "k": r["kind"], "src": sorted({p["src"] for p in r["parts"]})} for r in readings],
        "w": words,
        "h": recall_hint(readings),
    })

json.dump(index, open(os.path.join(out_dir, "plan.json"), "w", encoding="utf-8"),
          ensure_ascii=False, separators=(",", ":"))
total = sum(os.path.getsize(os.path.join(out_dir, "days", f)) for f in os.listdir(os.path.join(out_dir, "days")))
print(f"wrote {len(index)} days, {total/1e6:.1f} MB of text, {sum(x['w'] for x in index):,} words")
if problems:
    print("PROBLEMS:")
    print("\n".join(problems))
    sys.exit(1)
