# MinIO больше не публикует образы (Docker Hub, quay.io): pgsty — совместимый форк
FROM pgsty/mc:RELEASE.2026-09-16T00-00-00Z AS minio-client

FROM postgres:16-alpine

COPY --from=minio-client /usr/bin/mc /usr/local/bin/mc
COPY backup.sh /usr/local/bin/saq-backup
RUN sed -i 's/\r$//' /usr/local/bin/saq-backup && chmod +x /usr/local/bin/saq-backup

ENTRYPOINT ["/usr/local/bin/saq-backup"]