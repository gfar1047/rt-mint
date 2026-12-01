FROM apify/actor-node-chrome:20
COPY package*.json ./
RUN npm --quiet set progress=false && npm install --omit=dev
COPY . .
CMD node main.js
