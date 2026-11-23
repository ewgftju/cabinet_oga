from contextvars import ContextVar

# Set/reset by middleware; no global thread-local leakage between requests.
current_request = ContextVar('audit_current_request', default=None)
