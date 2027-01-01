from django.contrib import admin
from django.urls import include, path, re_path

from config.views import dashboard


urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/", include("api.urls")),
    re_path(r"^(?!api/|admin/).*", dashboard, name="dashboard"),
]
