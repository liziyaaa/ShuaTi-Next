"""Canonical registration identities. No email or phone ownership is implied."""

import re

from django.core.exceptions import ValidationError
from django.core.validators import validate_email

LOCAL = re.compile(r"[a-z0-9_]{3,30}")
PHONE = re.compile(r"(?:(?:\+|00)86)?(1[3-9][0-9]{9})")
EMAIL = re.compile(
    r"[a-z0-9_+%-]+(?:\.[a-z0-9_+%-]+)*@"
    r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}"
)


def account_name(raw, *, legacy=False):
    if not isinstance(raw, str):
        return None
    name = raw.strip().lower()
    if len(name) > 150:
        return None
    phone = PHONE.fullmatch(re.sub(r"(?<=[0-9])[- ](?=[0-9])", "", name))
    if phone:
        return phone[1]
    if EMAIL.fullmatch(name) and len(name.partition("@")[0]) <= 64:
        try:
            validate_email(name)
        except ValidationError:
            return None
        return name
    # Allow previous usernames only during authentication.
    if legacy and LOCAL.fullmatch(name):
        return name
    return None


def can_report(user):
    return (
        user.is_active
        and user.is_staff
        and user.has_perms(("auth.view_user", "study.view_event"))
    )
