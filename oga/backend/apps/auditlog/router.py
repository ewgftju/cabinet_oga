class AuditRouter:
    def allow_migrate(self, db, app_label, model_name=None, **hints):
        # Tables are migrated once through default, not twice on the same physical DB.
        if db == 'audit_log':
            return False
        if app_label == 'auditlog':
            return db == 'default'
        return None
