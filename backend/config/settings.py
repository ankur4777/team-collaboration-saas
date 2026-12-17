"""Configuration for the multi-tenant team collaboration application.

SECURITY: set DEBUG=False, SECRET_KEY, ALLOWED_HOSTS, CSRF_TRUSTED_ORIGINS,
EMAIL_* and HTTPS settings before putting this service on the internet.
"""
from pathlib import Path
import os
import base64
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR.parent / '.env')
load_dotenv(BASE_DIR / '.env')

DEBUG = os.getenv('DJANGO_DEBUG', 'false').lower() == 'true'
SECRET_KEY = os.getenv('DJANGO_SECRET_KEY', 'unsafe-local-only-secret-change-me')
if not DEBUG and SECRET_KEY == 'unsafe-local-only-secret-change-me':
    raise RuntimeError('Set DJANGO_SECRET_KEY before running with DJANGO_DEBUG=false')
ALLOWED_HOSTS = [v.strip() for v in os.getenv('DJANGO_ALLOWED_HOSTS', 'localhost,127.0.0.1,api').split(',') if v.strip()]
CSRF_TRUSTED_ORIGINS = [v.strip() for v in os.getenv('DJANGO_CSRF_TRUSTED_ORIGINS', 'http://localhost:5173').split(',') if v.strip()]
FRONTEND_ORIGIN = os.getenv('FRONTEND_ORIGIN', 'http://localhost:5173').rstrip('/')

INSTALLED_APPS = [
    'daphne', 'django.contrib.admin', 'django.contrib.auth', 'django.contrib.contenttypes',
    'django.contrib.sessions', 'django.contrib.messages', 'django.contrib.staticfiles',
    'rest_framework', 'channels', 'workspace', 'mailbox_app',
]
MIDDLEWARE = [
    'django.middleware.security.SecurityMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'workspace.device_sessions.SessionSecurityMiddleware',
    'workspace.department_access.DepartmentAccessMiddleware',
    'workspace.workspace_admin_activity_audit.WorkspaceAdminActivityAuditMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]
ROOT_URLCONF = 'config.urls'
TEMPLATES = [{
    'BACKEND': 'django.template.backends.django.DjangoTemplates',
    'DIRS': [], 'APP_DIRS': True,
    'OPTIONS': {'context_processors': [
        'django.template.context_processors.debug',
        'django.template.context_processors.request',
        'django.contrib.auth.context_processors.auth',
        'django.contrib.messages.context_processors.messages',
    ]},
}]
WSGI_APPLICATION = 'config.wsgi.application'
ASGI_APPLICATION = 'config.asgi.application'
AUTH_USER_MODEL = 'workspace.User'

if os.getenv('DB_ENGINE', 'mysql') == 'sqlite':
    DATABASES = {'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': BASE_DIR / 'db.sqlite3'}}
else:
    DATABASES = {'default': {
        'ENGINE': 'django.db.backends.mysql',
        'NAME': os.getenv('MYSQL_DATABASE', 'teamworkspace'),
        'USER': os.getenv('MYSQL_USER', 'teamworkspace'),
        'PASSWORD': os.getenv('MYSQL_PASSWORD', ''),
        'HOST': os.getenv('MYSQL_HOST', '127.0.0.1'),
        'PORT': os.getenv('MYSQL_PORT', '3306'),
        'OPTIONS': {'charset': 'utf8mb4'},
        'CONN_MAX_AGE': 60,
    }}

AUTH_PASSWORD_VALIDATORS = [
    {'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator'},
    {'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator', 'OPTIONS': {'min_length': 10}},
    {'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator'},
    {'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator'},
]
REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': ['rest_framework.authentication.SessionAuthentication'],
    'DEFAULT_PERMISSION_CLASSES': ['rest_framework.permissions.IsAuthenticated'],
    'DEFAULT_RENDERER_CLASSES': ['rest_framework.renderers.JSONRenderer'],
}
REDIS_URL = os.getenv('REDIS_URL', 'redis://127.0.0.1:6379/0')
CHANNEL_LAYERS = {
    'default': {
        'BACKEND': 'channels_redis.core.RedisChannelLayer',
        'CONFIG': {'hosts': [{'address': REDIS_URL, 'socket_timeout': None, 'socket_connect_timeout': 5}]},
    }
}
WEBSOCKET_ALLOWED_ORIGINS = [v.strip() for v in os.getenv('WEBSOCKET_ALLOWED_ORIGINS', 'http://localhost:5173').split(',') if v.strip()]

LANGUAGE_CODE = 'en-us'
TIME_ZONE = 'UTC'
USE_I18N = True
USE_TZ = True
STATIC_URL = 'static/'
# Private files are accessed only through authenticated attachment API views.
MEDIA_ROOT = BASE_DIR / 'private_uploads'
STATIC_ROOT = BASE_DIR / 'staticfiles'
DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = 'Lax'
SESSION_COOKIE_SECURE = not DEBUG
CSRF_COOKIE_SAMESITE = 'Lax'
CSRF_COOKIE_SECURE = not DEBUG
SECURE_SSL_REDIRECT = os.getenv('SECURE_SSL_REDIRECT', 'false').lower() == 'true'
SECURE_HSTS_SECONDS = int(os.getenv('SECURE_HSTS_SECONDS', '0'))
SECURE_CONTENT_TYPE_NOSNIFF = True
X_FRAME_OPTIONS = 'DENY'
EMAIL_BACKEND = os.getenv('EMAIL_BACKEND', 'django.core.mail.backends.console.EmailBackend')
# Outbound application mail; credentials are supplied only in the server environment.
EMAIL_HOST = os.getenv('EMAIL_HOST', 'localhost')
EMAIL_PORT = int(os.getenv('EMAIL_PORT', '25'))
EMAIL_HOST_USER = os.getenv('EMAIL_HOST_USER', '')
EMAIL_HOST_PASSWORD = os.getenv('EMAIL_HOST_PASSWORD', '')
EMAIL_USE_TLS = os.getenv('EMAIL_USE_TLS', 'false').lower() == 'true'
EMAIL_USE_SSL = os.getenv('EMAIL_USE_SSL', 'false').lower() == 'true'
EMAIL_TIMEOUT = int(os.getenv('EMAIL_TIMEOUT', '15'))

DEFAULT_FROM_EMAIL = os.getenv('DEFAULT_FROM_EMAIL', 'TeamWorkspace <noreply@example.local>')
PASSWORD_RESET_TIMEOUT = int(os.getenv('PASSWORD_RESET_TIMEOUT', '3600'))
SECURE_REFERRER_POLICY = 'no-referrer'  # Account recovery links must not leak via Referer.
# For first-party SPA via the Vite proxy; no wildcard credentialed CORS.


# Personal, organization-scoped mailbox connections. Keep encryption keys stable.
MAIL_LOCAL_ENABLED = os.getenv('MAIL_LOCAL_ENABLED', str(DEBUG)).lower() == 'true'
MAIL_TOKEN_ENCRYPTION_KEY = os.getenv('MAIL_TOKEN_ENCRYPTION_KEY', '')
MAIL_GOOGLE_CLIENT_ID = os.getenv('MAIL_GOOGLE_CLIENT_ID', '')
def mail_client_secret(name):
    """The setup helper uses Base64 to preserve secret characters across dotenv parsers."""
    encoded = os.getenv(name + '_BASE64', '')
    if encoded:
        try:
            return base64.b64decode(encoded, validate=True).decode('utf-8')
        except (ValueError, UnicodeError):
            return ''  # Report unconfigured without breaking startup or exposing the value.
    return os.getenv(name, '')

MAIL_GOOGLE_CLIENT_SECRET = mail_client_secret('MAIL_GOOGLE_CLIENT_SECRET')
MAIL_MICROSOFT_CLIENT_ID = os.getenv('MAIL_MICROSOFT_CLIENT_ID', '')
MAIL_MICROSOFT_CLIENT_SECRET = mail_client_secret('MAIL_MICROSOFT_CLIENT_SECRET')
MAIL_MICROSOFT_TENANT = os.getenv('MAIL_MICROSOFT_TENANT', 'common')
MAIL_CALLBACK_ORIGIN = os.getenv('MAIL_CALLBACK_ORIGIN', FRONTEND_ORIGIN)
DATA_UPLOAD_MAX_MEMORY_SIZE = 16 * 1024 * 1024


# Native WebRTC calls. Configure your own authorized STUN/TURN services for WAN connectivity.
CALL_STUN_URLS = [v.strip() for v in os.getenv('CALL_STUN_URLS','').split(',') if v.strip()]
CALL_TURN_URLS = [v.strip() for v in os.getenv('CALL_TURN_URLS','').split(',') if v.strip()]
CALL_TURN_SHARED_SECRET = os.getenv('CALL_TURN_SHARED_SECRET','')
CALL_ICE_TRANSPORT_POLICY = os.getenv('CALL_ICE_TRANSPORT_POLICY','all')

# Optional LibreTranslate-compatible service. Set an administrator-owned endpoint.
CALL_TRANSLATE_URL = os.getenv('CALL_TRANSLATE_URL', '')
CALL_TRANSLATE_API_KEY = os.getenv('CALL_TRANSLATE_API_KEY', '')

# Commercial billing document issuer; configure the real legal business name before use.
BILLING_ISSUER_NAME = os.getenv('BILLING_ISSUER_NAME', 'TeamWorkspace')[:140]

# Optional Web Push credentials for background incoming-call alerts.
CALL_PUSH_PUBLIC_KEY = os.getenv('CALL_PUSH_PUBLIC_KEY', '')
CALL_PUSH_PRIVATE_KEY = os.getenv('CALL_PUSH_PRIVATE_KEY', '')
CALL_PUSH_SUBJECT = os.getenv('CALL_PUSH_SUBJECT', '')
