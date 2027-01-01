from django.conf import settings
from django.http import HttpResponse
from django.utils.cache import patch_vary_headers


class ApiCorsMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response
        self.allowed_origins = set(settings.VISIONX_CORS_ALLOWED_ORIGINS)

    def __call__(self, request):
        is_api_request = request.path == "/api" or request.path.startswith("/api/")
        origin = request.headers.get("Origin", "").rstrip("/")
        allowed_origin = is_api_request and origin in self.allowed_origins

        if allowed_origin and request.method == "OPTIONS":
            response = HttpResponse(status=204)
        else:
            response = self.get_response(request)

        if allowed_origin:
            response["Access-Control-Allow-Origin"] = origin
            response["Access-Control-Allow-Methods"] = (
                "GET, POST, PUT, PATCH, DELETE, OPTIONS"
            )
            response["Access-Control-Allow-Headers"] = (
                "Accept, Authorization, Content-Type, X-Requested-With"
            )
            patch_vary_headers(response, ("Origin",))

        return response
