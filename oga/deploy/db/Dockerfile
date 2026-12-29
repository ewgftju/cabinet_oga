FROM postgres:16-alpine

COPY init-databases.sh /docker-entrypoint-initdb.d/10-init-databases.sh
RUN sed -i 's/\r$//' /docker-entrypoint-initdb.d/10-init-databases.sh && \
    chmod +x /docker-entrypoint-initdb.d/10-init-databases.sh
