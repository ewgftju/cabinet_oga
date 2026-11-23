FROM quay.io/minio/mc:RELEASE.2025-04-16T18-13-26Z AS minio-client

FROM postgres:16-alpine

COPY --from=minio-client /usr/bin/mc /usr/local/bin/mc
COPY backup.sh /usr/local/bin/saq-backup
RUN sed -i 's/\r$//' /usr/local/bin/saq-backup && chmod +x /usr/local/bin/saq-backup

ENTRYPOINT ["/usr/local/bin/saq-backup"]