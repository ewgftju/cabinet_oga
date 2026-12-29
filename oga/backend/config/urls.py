from django.contrib import admin
from django.urls import include, path
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView

from apps.core.views import health_check

handler404 = "apps.core.views.page_not_found"
handler500 = "apps.core.views.server_error"

urlpatterns = [
    path("api/health/", health_check, name="health-check"),
    path("admin/", admin.site.urls),
    path("api/schema/", SpectacularAPIView.as_view(), name="schema"),
    path("api/docs/", SpectacularSwaggerView.as_view(url_name="schema"), name="swagger-ui"),
    path("api/auth/", include("apps.accounts.urls")),
    path("api/notifications/", include("apps.notifications.urls")),
    path("api/", include("apps.cabinet.api.urls")),
    # Модули-источники ВГА, СВА и профконтроль — служебным токеном SAQ ID
    path("api/integration/v1/", include("apps.cabinet.integration.urls")),
]
