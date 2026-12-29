# MinIO больше не публикует образы (Docker Hub, quay.io): pgsty — совместимый форк
FROM pgsty/mc:RELEASE.2026-09-16T00-00-00Z

# Без RUN: в образе pgsty/mc нет sed. LF у init.sh гарантирует .gitattributes
COPY --chmod=755 init.sh /usr/local/bin/saq-minio-init

ENTRYPOINT ["/usr/local/bin/saq-minio-init"]
