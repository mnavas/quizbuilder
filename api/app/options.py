"""Which answers can change places."""
import re

from app.models.core import Question

# "All of the above" stops making sense when the answers are shuffled
FIXED_ORDER = re.compile(
    r"\b(all|none|both|neither) (of )?(the )?(above|these|them)|\b(todas|todos|ninguna|ninguno|ambas|ambos)\b"
    r"|\b(las|los) (dos|tres) anteriores\b|\b[a-e] (and|y|e) [a-e]\b", re.I)


def _text(node) -> str:
    if isinstance(node, dict):
        return node.get("text", "") + " ".join(_text(c) for c in node.get("content") or [])
    return ""


def can_shuffle(q: Question) -> bool:
    return (q.type not in ("true_false", "scale") and isinstance(q.options_json, list) and len(q.options_json) > 1
            and not any(FIXED_ORDER.search(_text(o.get("content_json"))) for o in q.options_json if isinstance(o, dict)))
