from django.contrib import admin, messages
from django.db import transaction
from django.shortcuts import redirect
from django.utils import timezone

from .models import Share

admin.site.site_header = "捞我 · 平台管理"
admin.site.site_title = "捞我"
admin.site.index_title = "平台管理"


@admin.register(Share)
class ShareAdmin(admin.ModelAdmin):
    list_display = (
        "title",
        "owner",
        "version",
        "active",
        "listed",
        "review",
        "expires",
    )
    list_filter = ("review", "listed", "active")
    readonly_fields = (
        "owner",
        "version",
        "title",
        "review",
        "listed",
        "private",
        "share_id",
    )
    fields = (*readonly_fields, "active", "expires")
    search_fields = ("title",)
    change_form_template = "admin/share_review.html"

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    @transaction.atomic
    def change_view(self, request, object_id, form_url="", extra_context=None):
        obj = self.get_object(request, object_id)
        if not obj or not self.has_change_permission(request, obj):
            return super().change_view(request, object_id, form_url)
        if request.method == "POST":
            obj = Share.objects.select_for_update().get(pk=obj.pk)
            decision = request.POST.get("decision")
            if request.POST.get("reviewed") != obj.updated.isoformat():
                self.message_user(
                    request, "版本或状态已变化，请重新核对。", messages.ERROR
                )
                return redirect(request.path)
            if decision:
                if (
                    decision == "approve"
                    and obj.review == "pending"
                    and obj.active
                    and obj.owner.is_active
                    and (not obj.expires or obj.expires > timezone.now())
                ):
                    obj.set_access("public")
                    message = "已通过并公开"
                elif decision == "reject" and (obj.review == "pending" or obj.listed):
                    obj.set_access("rejected")
                    message = "已移出广场"
                else:
                    self.message_user(request, "当前状态无法审核。", messages.ERROR)
                    return redirect(request.path)
                obj.save()
                self.log_change(request, obj, f"{message} v{obj.version}")
                self.message_user(request, message)
                return redirect("admin:study_share_changelist")
        context = {"reviewed": obj.updated.isoformat()}
        if obj.active and (obj.review == "pending" or obj.listed):
            body = obj.editions.get(version=obj.version).content
            context["chapters"] = body.get("banks", [body])
        return super().change_view(request, object_id, form_url, context)
