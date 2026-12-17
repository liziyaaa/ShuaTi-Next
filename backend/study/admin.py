from django.contrib import admin

from .models import Share

admin.site.site_header = "我爱刷题 · 平台管理"


admin.site.site_title = "我爱刷题"
admin.site.index_title = "平台管理"


@admin.register(Share)
class ShareAdmin(admin.ModelAdmin):
    list_display = ("title", "owner", "version", "active", "listed", "expires")
    readonly_fields = ("owner", "version", "bank", "code", "title")
    search_fields = ("title",)

    def has_add_permission(self, request):
        return False
