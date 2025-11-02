# Use Node LTS
FROM node:20-alpine

# Set working directory
WORKDIR /app

# Copy package files first for layer caching
COPY package*.json ./

# Install only production deps
RUN npm install --production

# Copy app source code
COPY . .

# Expose API port
EXPOSE 5000

# Set environment
ENV NODE_ENV=production

# Start the app
CMD ["node", "server.js"]
