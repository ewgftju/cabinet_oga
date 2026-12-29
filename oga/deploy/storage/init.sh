#!/bin/sh
# Идемпотентная инициализация MinIO: bucket с версионированием, пользователь приложения без права
# удаления (направленные PDF и вложения неизменяемы) и пользователь резервного копирования только на чтение.
set -eu

mc alias set saq http://minio:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null
mc mb --ignore-existing "saq/$MINIO_BUCKET"
mc version enable "saq/$MINIO_BUCKET"

cat > /tmp/app-policy.json <<POLICY
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:GetBucketLocation", "s3:ListBucket", "s3:ListBucketMultipartUploads"],
      "Resource": ["arn:aws:s3:::$MINIO_BUCKET"]
    },
    {
      "Effect": "Allow",
      "Action": ["s3:GetObject", "s3:PutObject", "s3:AbortMultipartUpload", "s3:ListMultipartUploadParts"],
      "Resource": ["arn:aws:s3:::$MINIO_BUCKET/*"]
    }
  ]
}
POLICY

mc admin policy create saq saq-oga-app /tmp/app-policy.json
mc admin user info saq "$MINIO_APP_USER" >/dev/null 2>&1 || \
    mc admin user add saq "$MINIO_APP_USER" "$MINIO_APP_PASSWORD"
mc admin policy attach saq saq-oga-app --user "$MINIO_APP_USER" || true

if [ -n "${MINIO_BACKUP_PASSWORD:-}" ]; then
    cat > /tmp/backup-policy.json <<POLICY
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:GetBucketLocation", "s3:ListBucket"],
      "Resource": ["arn:aws:s3:::$MINIO_BUCKET"]
    },
    {
      "Effect": "Allow",
      "Action": ["s3:GetObject"],
      "Resource": ["arn:aws:s3:::$MINIO_BUCKET/*"]
    }
  ]
}
POLICY
    mc admin policy create saq saq-oga-backup /tmp/backup-policy.json
    mc admin user info saq "$MINIO_BACKUP_USER" >/dev/null 2>&1 || \
        mc admin user add saq "$MINIO_BACKUP_USER" "$MINIO_BACKUP_PASSWORD"
    mc admin policy attach saq saq-oga-backup --user "$MINIO_BACKUP_USER" || true
fi

echo "MinIO initialised: bucket=$MINIO_BUCKET user=$MINIO_APP_USER"
