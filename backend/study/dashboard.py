from datetime import timedelta

from django.contrib import admin, messages
from django.contrib.auth.models import Permission, User
from django.core.exceptions import PermissionDenied
from django.core.paginator import Paginator
from django.db import transaction
from django.db.models import Count, Max, Q
from django.shortcuts import get_object_or_404, redirect, render
from django.utils import timezone
from django.views.decorators.http import require_http_methods

from .accounts import can_report
from .admin import moderate
from .catalog import match_metadata
from .models import Event, Share


@transaction.atomic
def manage_user(request):
    if not request.user.has_perm("auth.change_user"):
        raise PermissionDenied
    u = get_object_or_404(
        User.objects.select_for_update(),
        pk=request.POST.get("target"),
        is_staff=False,
        is_superuser=False,
    )
    action = request.POST.get("action")
    if action in ("enable", "disable"):
        u.is_active = action == "enable"
        u.save(update_fields=["is_active"])
        label = "已启用账号" if u.is_active else "已停用账号"
    elif action in ("grant", "remove") and request.user.is_superuser:
        perm = Permission.objects.get(
            content_type__app_label="study",
            content_type__model="share",
            codename="publish_bank",
        )
        if action == "grant":
            u.user_permissions.add(perm)
            label = "已允许直接公开"
        else:
            u.user_permissions.remove(perm)
            label = "已取消直接公开"
    else:
        raise PermissionDenied
    admin.site.get_model_admin(User).log_change(request, u, label)
    messages.success(request, label)
    return redirect(request.get_full_path())


def review_page(request):
    if not request.user.has_perm("study.change_share"):
        raise PermissionDenied
    queue = Share.objects.filter(active=True, private=False).filter(
        Q(listed=True) | Q(review="pending") | Q(review="rejected")
    )
    if request.method == "POST":
        with transaction.atomic():
            item = get_object_or_404(
                queue.select_for_update(), share_id=request.POST.get("target")
            )
            if request.POST.get("reviewed") != item.updated.isoformat():
                messages.error(request, "题库已更新，请重新核对")
            else:
                moderate(request, item, request.POST.get("action"))
        return redirect(
            request.path
            + "?tab=banks&scope="
            + ("public" if request.GET.get("scope") == "public" else "pending")
        )
    scope = request.GET.get("scope", "pending")
    q = request.GET.get("q", "").strip()[:100]
    if scope == "public":
        items = queue.filter(listed=True)
    elif scope == "rejected":
        items = queue.filter(review="rejected")
    else:
        scope = "pending"
        items = queue.filter(review="pending")
    if q:
        items = items.filter(
            Q(title__icontains=q)
            | Q(short_code__iexact=q)
            | Q(owner__username__icontains=q)
            | Q(owner__profile__nickname__icontains=q)
            | match_metadata(q)
        )
    page = Paginator(
        items.select_related("owner", "owner__profile")
        .defer("owner__profile__avatar", "search_text")
        .order_by("-updated", "-pk"),
        20,
    ).get_page(request.GET.get("page"))
    for item in page:
        if str(item.share_id) == request.GET.get("open") and scope != "rejected":
            body = item.editions.get(version=item.version).content
            item.chapters = body.get("banks", [body])
            item.reviewed = item.updated.isoformat()
    return render(
        request,
        "admin/overview.html",
        dict(
            banks=True,
            scope=scope,
            page=page,
            q=q,
            pending=queue.filter(review="pending").count(),
        ),
    )


@require_http_methods(["GET", "POST"])
def dashboard(request):
    if not can_report(request.user):
        raise PermissionDenied

    if request.GET.get("tab") == "banks":
        return review_page(request)
    if request.method == "POST":
        return manage_user(request)
    users = (
        User.objects.filter(is_staff=False)
        .select_related("profile")
        .defer("profile__avatar")
    )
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
        users = users.filter(
            Q(username__icontains=q)
            | Q(email__icontains=q)
            | Q(profile__nickname__icontains=q)
        )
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
    direct = set(
        User.objects.filter(
            pk__in=[u.pk for u in page],
            user_permissions__content_type__app_label="study",
            user_permissions__codename="publish_bank",
        ).values_list("pk", flat=True)
    )
    inherited = set(
        User.objects.filter(
            pk__in=[u.pk for u in page],
            groups__permissions__content_type__app_label="study",
            groups__permissions__codename="publish_bank",
        ).values_list("pk", flat=True)
    )
    for u in page:
        u.direct = u.pk in direct
        u.inherited = u.pk in inherited
        u.stats = indexed.get(u.pk, {})
        if u.stats.get("answers"):
            u.accuracy = f"{u.stats['correct'] / u.stats['answers']:.0%}"
    return render(
        request,
        "admin/overview.html",
        dict(
            totals=totals,
            pending=Share.objects.filter(
                active=True, private=False, review="pending"
            ).count()
            if request.user.has_perm("study.change_share")
            else 0,
            page=page,
            q=q,
            scope=scope,
        ),
    )
