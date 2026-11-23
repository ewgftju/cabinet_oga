FROM quay.io/minio/mc:RELEASE.2025-04-16T18-13-26Z

# Без RUN: в образе minio/mc с Docker Hub нет sed. LF у init.sh гарантирует .gitattributes
COPY --chmod=755 init.sh /usr/local/bin/saq-minio-init

ENTRYPOINT ["/usr/local/bin/saq-minio-init"]
