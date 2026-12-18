"""Searchable metadata of the current edition, never answers or user records."""

import re
import unicodedata

from django.db.models import Q


def normalize(value):
    return re.sub(r"[\W_]+", "", unicodedata.normalize("NFKC", value).casefold())


def search_terms(query):
    words = [normalize(x) for x in query.split()]
    return list(dict.fromkeys(filter(None, words)))[:12]


def search_text(banks):
    fields = {}
    for bank in banks:
        for value in [bank["course"], bank.get("chapter", ""), *bank.get("tags", [])]:
            fields[normalize(value)] = None
    return " ".join(fields)


def match_metadata(query):
    matches = Q()
    for term in search_terms(query):
        direct = Q(search_text__contains=term)
        # Bounded gaps let Chinese abbreviations match within a field only.
        # No pattern syntax is accepted from the user.
        if re.fullmatch("[一-鿿]{2,8}", term):
            direct |= Q(search_text__regex="[一-鿿]{0,3}".join(term))
        matches &= direct
    return matches
