"""Local vector store for requirement chunks.

Vectors live in SQLite. Each chunk is a hashed token embedding, and a question
is answered by cosine similarity inside one client project. Near-equal matches
are returned newest first so a later statement replaces an older one.
"""

import hashlib
import json
import math
import re
import sqlite3
import sys
from pathlib import Path

DIM = 384
ROOT = Path(__file__).resolve().parents[1]
DB_PATH = ROOT / "data" / "vectors.sqlite"


STOP = {
    "what", "which", "when", "where", "who", "whom", "whose", "why", "how",
    "any", "there", "this", "that", "have", "does", "your", "with", "from",
    "about", "into", "project", "file", "stored", "store",
}


def tokens(text: str) -> list[str]:
    words = re.findall(r"[a-z0-9]+", text.lower())
    return words + [f"{left}_{right}" for left, right in zip(words, words[1:])]


def stem(word: str) -> str:
    for suffix in ("ing", "tion", "ment", "ness", "able", "ers", "ies", "ied", "ed", "es", "s"):
        if len(word) > len(suffix) + 3 and word.endswith(suffix):
            return word[: -len(suffix)]
    return word


def lexical(question: str, content: str, doc_name: str) -> float:
    asked = []
    for word in re.findall(r"[a-z0-9]+", question.lower()):
        if len(word) <= 3 or word in STOP:
            continue
        root = stem(word)
        if root not in asked:
            asked.append(root)
    if not asked:
        return 0
    hay = {stem(word) for word in re.findall(r"[a-z0-9]+", f"{doc_name} {content}".lower()) if len(word) > 2}
    hits = 0
    for word in asked:
        if word in hay or any(len(item) > 3 and (item.startswith(word) or word.startswith(item)) for item in hay):
            hits += 1
    return hits / len(asked)


def embed(text: str) -> list[float]:
    vector = [0.0] * DIM
    for token in tokens(text):
        digest = hashlib.sha256(token.encode("utf-8")).digest()
        slot = int.from_bytes(digest[:4], "little") % DIM
        sign = 1.0 if digest[4] % 2 == 0 else -1.0
        vector[slot] += sign
    norm = math.sqrt(sum(value * value for value in vector)) or 1.0
    return [value / norm for value in vector]


def connect() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(DB_PATH)
    db.execute(
        """
        CREATE TABLE IF NOT EXISTS vectors (
          row_id TEXT PRIMARY KEY,
          client_id TEXT NOT NULL,
          project_id TEXT NOT NULL,
          uploaded_at TEXT NOT NULL,
          payload TEXT NOT NULL,
          vector TEXT NOT NULL
        )
        """
    )
    db.execute("CREATE INDEX IF NOT EXISTS vectors_project ON vectors(client_id, project_id)")
    columns = {row[1] for row in db.execute("PRAGMA table_info(vectors)")}
    if "active" not in columns:
        db.execute("ALTER TABLE vectors ADD COLUMN active INTEGER NOT NULL DEFAULT 1")
    if "doc_id" not in columns:
        db.execute("ALTER TABLE vectors ADD COLUMN doc_id TEXT NOT NULL DEFAULT ''")
    return db


def index_project(body: dict) -> dict:
    project_id = body["projectId"]
    client_id = body.get("clientId")
    chunks = body.get("chunks") or []
    db = connect()
    active_ids: list[str] = []
    for chunk in chunks:
        text = f"{chunk.get('docName', '')}\n{chunk.get('sectionOrPage', '')}\n{chunk.get('content', '')}"
        row_id = f"{chunk['docId']}:{chunk['id']}"
        active_ids.append(row_id)
        db.execute(
            """
            INSERT INTO vectors (row_id, client_id, project_id, uploaded_at, payload, vector, active, doc_id)
            VALUES (?, ?, ?, ?, ?, ?, 1, ?)
            ON CONFLICT(row_id) DO UPDATE SET
              client_id = excluded.client_id,
              project_id = excluded.project_id,
              uploaded_at = excluded.uploaded_at,
              payload = excluded.payload,
              vector = excluded.vector,
              active = 1,
              doc_id = excluded.doc_id
            """,
            (
                row_id,
                chunk["clientId"],
                chunk["projectId"],
                chunk.get("uploadedAt") or "",
                json.dumps(chunk),
                json.dumps(embed(text)),
                chunk["docId"],
            ),
        )
    if client_id:
        if active_ids:
            marks = ",".join("?" for _ in active_ids)
            db.execute(
                f"UPDATE vectors SET active = 0 WHERE project_id = ? AND client_id = ? AND row_id NOT IN ({marks})",
                (project_id, client_id, *active_ids),
            )
        else:
            db.execute("UPDATE vectors SET active = 0 WHERE project_id = ? AND client_id = ?", (project_id, client_id))
    kept = db.execute(
        "SELECT COUNT(*) FROM vectors WHERE project_id = ? AND active = 0",
        (project_id,),
    ).fetchone()[0]
    count = db.execute(
        "SELECT COUNT(*) FROM vectors WHERE project_id = ? AND active = 1",
        (project_id,),
    ).fetchone()[0]
    db.commit()
    db.close()
    return {"indexed": count, "inactive": kept}


def cosine(left: list[float], right: list[float]) -> float:
    return sum(a * b for a, b in zip(left, right))


def query(body: dict) -> dict:
    question = body.get("question") or ""
    client_id = body["clientId"]
    project_id = body["projectId"]
    limit = int(body.get("limit") or 6)
    probe = embed(question)
    db = connect()
    rows = db.execute(
        "SELECT uploaded_at, payload, vector FROM vectors WHERE client_id = ? AND project_id = ? AND active = 1",
        (client_id, project_id),
    ).fetchall()
    db.close()
    scored = []
    for uploaded_at, payload, vector in rows:
        score = cosine(probe, json.loads(vector))
        chunk = json.loads(payload)
        content = str(chunk.get("content") or "")
        overlap = lexical(question, content, str(chunk.get("docName") or ""))
        if score <= 0 and overlap <= 0:
            continue
        # A stored question echoes the user's words and would otherwise outrank the statement that answers it.
        if content.rstrip().endswith("?") or re.match(r"^(what|who|why|how|when|where|which|is|are|do|does)\b", content, re.I):
            score *= 0.45
        chunk["score"] = round((0.55 * max(score, 0)) + (0.45 * overlap), 4)
        chunk["uploadedAt"] = uploaded_at
        if chunk["score"] >= 0.22 or overlap >= 0.34:
            scored.append(chunk)
    if not scored:
        return {"hits": [], "answer": missing()}
    best = max(item["score"] for item in scored)
    floor = max(0.08, best - 0.2)
    near = [item for item in scored if item["score"] >= floor]
    near.sort(key=lambda item: (item.get("score") or 0, item.get("uploadedAt") or ""), reverse=True)
    if near:
        best = near[0]["score"]
        tied = [item for item in near if best - item["score"] <= 0.05]
        rest = [item for item in near if item not in tied]
        tied.sort(key=lambda item: item.get("uploadedAt") or "", reverse=True)
        near = tied + rest
    hits = near[:limit]
    return {"hits": hits, "answer": compose(question, hits)}


def is_question_text(content: str) -> bool:
    text = content.strip()
    return text.endswith("?") or bool(
        re.match(r"^(what|who|whom|whose|why|how|when|where|which|is|are|am|can|could|do|does|did|should|will)\b", text, re.I)
    )


def missing() -> str:
    return "I don't have that stored in the vector database yet. Drop a requirement file, paste the notes, or tell me in the chat and I will store it."


def is_echo(question: str, content: str) -> bool:
    def norm(value: str) -> str:
        return re.sub(r"[^a-z0-9]+", " ", value.lower()).strip()

    asked = norm(question)
    stored = norm(content)
    if not asked or not stored:
        return False
    if stored == asked:
        return True
    return len(stored.split()) <= 2 and asked in stored


def compose(question: str, hits: list[dict]) -> str:
    facts = [hit for hit in hits if not is_question_text(str(hit.get("content") or ""))]
    richer = [hit for hit in facts if not is_echo(question, str(hit.get("content") or ""))]
    if richer:
        facts = richer
    if not facts:
        return missing()
    if len(re.findall(r"[A-Za-z0-9]+", question)) <= 3 and not re.search(r"\bname\b", question, re.I):
        counts: dict[str, int] = {}
        for hit in facts:
            name = str(hit.get("docName") or "the stored notes")
            counts[name] = counts.get(name, 0) + 1
        source = max(counts, key=counts.get)
        chosen = [hit for hit in facts if str(hit.get("docName") or "the stored notes") == source]
        return f"From {source}, stored in the vector database: {say(chosen[:3])}."
    if re.search(r"\bname\b", question, re.I):
        for hit in facts:
            found = re.search(r"\bname is\s+([A-Za-z][A-Za-z' -]{0,40})", str(hit.get("content") or ""), re.I)
            if not found:
                continue
            person = found.group(1).strip()
            source = str(hit.get("docName") or "the stored notes")
            return f"Your name is {person[:1].upper()}{person[1:]}. I read that from {source}, which is stored in the vector database."
    if re.match(r"^(what is in scope|what is included|whats included)\b", question, re.I):
        scoped = [hit for hit in facts if str(hit.get("sectionOrPage") or "").lower().startswith("in scope")] or facts
        return "From the requirements stored in the vector database, this is in scope: " + say(scoped) + "."
    if re.search(r"out of scope|excluded|not included", question, re.I):
        scoped = [hit for hit in facts if "out of scope" in str(hit.get("sectionOrPage") or "").lower()] or facts
        return "From the requirements stored in the vector database, this is left out: " + say(scoped) + "."
    same_doc = {str(hit.get("docName") or "") for hit in facts[:4]}
    if len(same_doc) == 1 and re.search(r"\b(any|there|have|about|project|file|document)\b", question, re.I):
        source = next(iter(same_doc)) or "the stored notes"
        return f"Yes. {source} is stored in the vector database. {say(facts[:3])}."
    best = facts[0]
    section = str(best.get("sectionOrPage") or "").lower()
    content = str(best.get("content") or "").strip()
    source = str(best.get("docName") or "the stored notes")
    if "out of scope" in section:
        return f"That sits outside the stored requirement. {source} says: {content}"
    if section.startswith("open"):
        return f"That is still open in {source}. {content}"
    related = [hit for hit in facts[1:3] if str(hit.get("content") or "").strip().lower() != content.lower()]
    spoken = f"From {source}, stored in the vector database: {content}"
    if related:
        spoken += " Related notes say: " + say(related) + "."
    return spoken


def say(hits: list[dict]) -> str:
    parts = []
    for hit in hits:
        text = str(hit.get("content") or "").strip().rstrip(".")
        if text and text not in parts:
            parts.append(text)
    return "; ".join(parts)


def main() -> None:
    if len(sys.argv) < 2 or sys.argv[1] not in {"index", "query"}:
        print("Use index or query.", file=sys.stderr)
        sys.exit(2)
    body = json.load(sys.stdin)
    result = index_project(body) if sys.argv[1] == "index" else query(body)
    json.dump(result, sys.stdout)


if __name__ == "__main__":
    main()
