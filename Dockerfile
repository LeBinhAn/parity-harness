# Official Playwright image with Chromium + deterministic Linux fonts preinstalled.
# Keeps visual diff rendering 100% consistent across macOS, Windows, and CI.
FROM mcr.microsoft.com/playwright:v1.50.0-noble

ENV NODE_ENV=production \
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1

WORKDIR /opt/parity-harness

COPY package.json tsconfig.json ./
RUN npm install --include=dev

COPY src ./src
RUN npm run build && npm link

# Mount any target repository to /workspace when running the container
WORKDIR /workspace

ENTRYPOINT ["parity-check"]
CMD ["--help"]
