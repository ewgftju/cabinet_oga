from rest_framework.permissions import BasePermission

from .models import Representative


class IsRepresentative(BasePermission):
    def has_permission(self, request, view):
        return isinstance(request.user, Representative)
