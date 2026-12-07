FROM node:24-slim
WORKDIR /app
COPY outputs ./outputs
ENV NODE_ENV=production PORT=4177 ROYAL_DB_PATH=/data/royalwear.sqlite ROYAL_UPLOADS_DIR=/data/uploads
VOLUME /data
EXPOSE 4177
CMD ["node","outputs/royalwear-admin/server.mjs"]
