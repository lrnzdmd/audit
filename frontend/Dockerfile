# syntax=docker/dockerfile:1

# Development image: source is mounted as a volume, node_modules stays in the image.
FROM node:26-alpine AS dev
WORKDIR /app
RUN chown node:node /app
USER node
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci
EXPOSE 5173
CMD ["npm", "run", "dev"]
