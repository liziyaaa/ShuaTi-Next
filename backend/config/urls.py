from django.conf import settings
from django.contrib import admin
from django.urls import path, re_path
from django.views.static import serve
from study import api
from study.dashboard import dashboard

urlpatterns = [
    path("admin/overview/", admin.site.admin_view(dashboard), name="overview"),
    path("admin/", admin.site.urls),
    path("health/", api.health),
]
urlpatterns += [
    path(f"api/v1/{name}/", getattr(api, name)) for name in ("auth", "sync", "share")
]
if settings.DEBUG:
    root = settings.BASE_DIR.parent / "frontend"
    urlpatterns += [
        path("", serve, {"document_root": root, "path": "index.html"}),
        re_path(r"^(?P<path>[^/]+)$", serve, {"document_root": root}),
    ]
