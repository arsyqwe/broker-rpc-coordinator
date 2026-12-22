"""Document service, written in Python. A complete XML-RPC server: XML text in, XML text out."""

import re
import xmlrpc.client
from collections import Counter

_receipt_number = 1000


def receipt(customer: str, item: str, quantity: int, total: float, currency: str) -> dict:
    """Issues a receipt. Every call uses up a new number, so the method is not idempotent."""
    global _receipt_number
    if not re.search(r"\w", customer):
        raise xmlrpc.client.Fault(10, "Customer name must contain letters or digits")
    _receipt_number += 1
    number = f"R-{_receipt_number}"
    text = "\n".join(
        [
            f"RECEIPT {number}",
            f"Customer : {customer.strip()}",
            f"Item     : {item.strip()} x {quantity}",
            f"Total    : {total:,.2f} {currency.upper()}",
        ]
    )
    return {"number": number, "text": text}


def analyze(text: str) -> dict:
    """Counts words and sentences and finds the most frequent words."""
    words = re.findall(r"\w+", text.lower())
    if not words:
        raise xmlrpc.client.Fault(11, "Text contains no words")
    return {
        "words": len(words),
        "sentences": len([s for s in re.split(r"[.!?]+", text) if s.strip()]),
        "topWords": [word for word, _ in Counter(words).most_common(3)],
    }


TURKISH_LETTERS = str.maketrans("çğıöşü", "cgiosu")


def slugify(text: str) -> dict:
    """Turns a text into the form used in web addresses, such as "hello-world"."""
    simple = text.replace("İ", "i").lower().translate(TURKISH_LETTERS)
    words = re.findall(r"\w+", simple)
    if not words:
        raise xmlrpc.client.Fault(12, "Text contains no words")
    return {"slug": "-".join(words)}


METHODS = {"receipt": receipt, "analyze": analyze, "slugify": slugify}


def handle(request: str) -> str:
    try:
        params, name = xmlrpc.client.loads(request)
        if name not in METHODS:
            raise xmlrpc.client.Fault(1, f"Unknown method {name}")
        return xmlrpc.client.dumps((METHODS[name](*params),), methodresponse=True)
    except xmlrpc.client.Fault as fault:
        return xmlrpc.client.dumps(fault, methodresponse=True)
    except Exception as error:  # a broken request must not take the service down
        return xmlrpc.client.dumps(xmlrpc.client.Fault(2, f"{type(error).__name__}: {error}"), methodresponse=True)
