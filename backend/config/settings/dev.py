from .base import *  # noqa: F403

DEBUG = True
JWT_REFRESH_COOKIE_SECURE = False  # HTTP en local
ALLOWED_HOSTS = ["localhost", "127.0.0.1", "[::1]", "backend"]
CORS_ALLOWED_ORIGINS = env.list(  # noqa: F405
    "CORS_ALLOWED_ORIGINS", default=["http://localhost:5173", "http://localhost:3000"]
)
REST_FRAMEWORK = {  # noqa: F405
    **REST_FRAMEWORK,  # noqa: F405
    "DEFAULT_RENDERER_CLASSES": [
        "rest_framework.renderers.JSONRenderer",
        "rest_framework.renderers.BrowsableAPIRenderer",
    ],
}
