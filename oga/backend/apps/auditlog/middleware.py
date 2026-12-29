import logging
from time import perf_counter
from uuid import uuid4

from django.utils import timezone

from .context import current_request
from .facade import AuditLogger

logger = logging.getLogger('saq.auditlog')


class AuditMiddleware:
    sync_capable = True
    async_capable = False

    def __init__(self, get_response):
        self.get_response = get_response

    def process_exception(self, request, exception):
        # Django normally converts exceptions to responses before __call__ sees them.
        request.audit_error_type = type(exception).__name__
        return None

    def __call__(self, request):
        request.audit_request_id = uuid4()
        token = current_request.set(request)
        started = perf_counter()
        occurred_at = timezone.now()
        status_code = 500
        error_type = ''
        try:
            response = self.get_response(request)
            status_code = response.status_code
            response['X-Request-ID'] = str(request.audit_request_id)
            return response
        except Exception as exc:
            error_type = type(exc).__name__
            raise
        finally:
            try:
                AuditLogger.http(request=request,status_code=status_code,
                                 duration_ms=(perf_counter()-started)*1000,
                                 occurred_at=occurred_at,
                                 error_type=error_type or getattr(request,'audit_error_type',''))
            except Exception as exc:
                logger.error('HTTP audit capture failed (%s)',type(exc).__name__)
            finally:
                current_request.reset(token)
