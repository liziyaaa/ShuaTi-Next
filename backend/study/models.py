import secrets
from django.db import models
from django.contrib.auth.models import User


def new_invite():
    return secrets.token_urlsafe(15)


def new_code():
    # 60 bits, case insensitive and no visually ambiguous digits
    return "".join(
        secrets.choice("23456789ABCDEFGHJKLMNPQRSTUVWXYZ") for _ in range(12)
    )


class Invite(models.Model):
    code = models.CharField(max_length=64, unique=True, default=new_invite)
    remaining = models.PositiveSmallIntegerField(default=1)
    publisher = models.BooleanField(default=False)
    expires = models.DateTimeField(null=True, blank=True)


class Event(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE)
    uid = models.UUIDField()
    payload = models.JSONField()
    created = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["user", "uid"], name="once_per_account")
        ]
        indexes = [models.Index(fields=["user", "id"])]


class Share(models.Model):
    owner = models.ForeignKey(User, on_delete=models.CASCADE)
    bank = models.UUIDField()
    code = models.CharField(max_length=16, default=new_code, unique=True)
    active = models.BooleanField(default=True)
    listed = models.BooleanField(default=False)
    expires = models.DateTimeField(blank=True, null=True)
    title = models.CharField(max_length=200)
    version = models.PositiveIntegerField(default=1)
    updated = models.DateTimeField(auto_now=True)

    class Meta:
        permissions = [("publish_bank", "发布共享题库")]


class Edition(models.Model):
    share = models.ForeignKey(Share, on_delete=models.CASCADE, related_name="editions")
    version = models.PositiveIntegerField()
    content = models.JSONField()

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["share", "version"], name="one_edition")
        ]
