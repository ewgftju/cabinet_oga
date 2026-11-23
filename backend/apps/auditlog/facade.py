import logging

from django.db import connections, transaction
from django.db.models import Model
from django.utils import timezone

from .context import current_request

logger = logging.getLogger('saq.auditlog')


def identity(value):
    if isinstance(value, Model):
        pk = value.pk
        return value._meta.label_lower[:128], str(pk)[:128] if pk is not None else ''
    return '', ''


def actor_id(actor=None):
    if actor is None:
        request = current_request.get()
        actor = getattr(request, 'user', None) if request is not None else None
    if actor is not None and getattr(actor, 'is_authenticated', False):
        return str(actor.pk)[:128]
    return ''


class AuditLogger:
    """Single write facade. No arbitrary metadata or request/response bodies accepted."""
    @staticmethod
    def _write(event):
        connection = None
        try:
            from .models import AuditEvent
            connection = connections['audit_log']
            # Misconfiguration must never make logging part of the business transaction.
            if connection.in_atomic_block or not connection.get_autocommit():
                raise RuntimeError('Audit connection must use autocommit')
            AuditEvent.objects.using('audit_log').create(**event)
        except Exception as exc:
            # Do not include exception messages, SQL, params or stack local variables.
            logger.error('Audit event could not be stored (%s)', type(exc).__name__)
        finally:
            if connection is not None and not connection.in_atomic_block:
                try:
                    connection.close()
                except Exception:
                    logger.error('Audit connection could not be closed')

    @classmethod
    def business(cls, *, action, outcome, actor=None, object=None, related=None,
                 duration_ms=0, error_type='', occurred_at=None, using='default'):
        request = current_request.get()
        object_type, object_id = identity(object)
        related_type, related_id = identity(related)
        event = dict(kind='business', action=action[:160], outcome=outcome,
                     actor_id=actor_id(actor), object_type=object_type, object_id=object_id,
                     related_type=related_type, related_id=related_id,
                     request_id=getattr(request, 'audit_request_id', None),
                     occurred_at=occurred_at or timezone.now(), duration_ms=max(0,int(duration_ms)),
                     error_type=error_type[:160])
        cls.record_business(event, using=using)

    @classmethod
    def record_business(cls, event, *, using='default'):
        # Scalar snapshot: later mutations/deletion of the object cannot change the record.
        snapshot = dict(event)
        if snapshot['outcome'] == 'success':
            transaction.on_commit(lambda: cls._write(snapshot), using=using, robust=True)
        else:
            cls._write(snapshot)

    @classmethod
    def http(cls, *, request, status_code, duration_ms, occurred_at, error_type=''):
        # URL template excludes arbitrary path parameters, query, cookies and headers.
        match = getattr(request, 'resolver_match', None)
        route = getattr(match, 'route', None)
        path = '/' + route.lstrip('/') if route is not None else '/<unresolved>'
        cls._write(dict(kind='http', action='http.request',
                        outcome='failure' if status_code>=400 else 'success',
                        request_id=request.audit_request_id, actor_id=actor_id(getattr(request,'user',None)),
                        method=request.method[:16], path=path[:2048], status_code=status_code,
                        duration_ms=max(0,int(duration_ms)),occurred_at=occurred_at,error_type=error_type[:160]))
