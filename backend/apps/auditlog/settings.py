from copy import deepcopy


def configure(namespace):
    """Called at the end of base settings. Same PostgreSQL database, independent connection."""
    apps = namespace['INSTALLED_APPS']
    if 'apps.auditlog' not in apps:
        apps.append('apps.auditlog')
    middleware = namespace['MIDDLEWARE']
    name = 'apps.auditlog.middleware.AuditMiddleware'
    if name not in middleware:
        middleware.insert(0, name)
    databases = namespace['DATABASES']
    if 'audit_log' not in databases:
        database = deepcopy(databases['default'])
        database.update(ATOMIC_REQUESTS=False, AUTOCOMMIT=True, CONN_MAX_AGE=0)
        if 'postgresql' in database['ENGINE']:
            options = database.setdefault('OPTIONS', {})
            options.setdefault('connect_timeout', 3)
            # Bound audit-write delays; preserve existing options.
            limits = ' -c statement_timeout=2000 -c lock_timeout=1000'
            options['options'] = (options.get('options', '') + limits).strip()
        databases['audit_log'] = database
    routers = namespace.setdefault('DATABASE_ROUTERS', [])
    router = 'apps.auditlog.router.AuditRouter'
    if router not in routers:
        routers.insert(0, router)
