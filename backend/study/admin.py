from django.contrib import admin
from .models import Invite, Share

admin.site.site_header = "我爱刷题 · 校内管理"


@admin.register(Invite)
class InviteAdmin(admin.ModelAdmin):
    list_display = ("code", "remaining", "publisher", "expires")


@admin.register(Share)
class ShareAdmin(admin.ModelAdmin):
    list_display = ("title", "owner", "version", "active", "listed", "expires")
    readonly_fields = ("owner", "version", "bank", "code", "title")
    search_fields = ("title",)

    def has_add_permission(self, request):
        return False
