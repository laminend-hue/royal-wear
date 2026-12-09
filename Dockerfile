FROM node:24-slim
WORKDIR /app
COPY outputs ./outputs
RUN mkdir -p /data/uploads && chown -R node:node /data /app
ENV NODE_ENV=production PORT=4177 ROYAL_DB_PATH=/data/royalwear.sqlite ROYAL_UPLOADS_DIR=/data/uploads ROYAL_SEED_CATALOG=1
USER node
VOLUME /data
EXPOSE 4177
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD ["node","-e","fetch('http://127.0.0.1:'+(process.env.PORT||4177)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node","outputs/royalwear-admin/server.mjs"]
