from datetime import timedelta

from django.contrib.auth.models import User
from django.core.exceptions import PermissionDenied
from django.core.paginator import Paginator
from django.db.models import Count, Max, Q
from django.shortcuts import render
from django.utils import timezone
from django.views.decorators.http import require_GET

from .accounts import can_report
from .models import Event


@require_GET
def dashboard(request):
    if not can_report(request.user):
        raise PermissionDenied

    users = User.objects.filter(is_staff=False)
    since = timezone.now() - timedelta(days=7)
    recent = Q(last_login__gte=since) | Q(
        pk__in=Event.objects.filter(created__gte=since).values("user_id")
    )
    totals = users.aggregate(
        accounts=Count("id"),
        new=Count("id", filter=Q(date_joined__date=timezone.localdate())),
        active=Count("id", filter=recent),
    )
    totals["answers"] = Event.objects.filter(
        user__is_staff=False, payload__kind="answer"
    ).count()

    q = request.GET.get("q", "").strip()[:150]
    scope = request.GET.get("scope", "")
    if q:
        users = users.filter(Q(username__icontains=q) | Q(email__icontains=q))
    if scope == "disabled":
        users = users.filter(is_active=False)
    elif scope == "recent":
        users = users.filter(recent)
    elif scope == "new":
        users = users.filter(date_joined__date=timezone.localdate())

    # Page users first. Aggregate only their synced events, never load bank text.
    page = Paginator(users.order_by("-date_joined", "-pk"), 25).get_page(
        request.GET.get("page")
    )
    activity = (
        Event.objects.filter(user_id__in=[u.pk for u in page])
        .values("user_id")
        .annotate(
            last=Max("created"),
            answers=Count("id", filter=Q(payload__kind="answer")),
            correct=Count("id", filter=Q(payload__kind="answer", payload__value=True)),
            exams=Count("id", filter=Q(payload__kind="exam")),
        )
    )
    indexed = {row["user_id"]: row for row in activity}
    for u in page:
        u.stats = indexed.get(u.pk, {})
        if u.stats.get("answers"):
            u.accuracy = f"{u.stats['correct'] / u.stats['answers']:.0%}"
    return render(
        request,
        "admin/overview.html",
        dict(
            totals=totals,
            page=page,
            q=q,
            scope=scope,
        ),
    )
