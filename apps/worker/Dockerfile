FROM node:22-alpine
WORKDIR /repo

# Pinned apple-codesign (rcodesign) release, baked into the image rather than left for
# the deploy environment to supply — same version .github/actions/install-rcodesign
# installs for CI. musl, not gnu — apple-codesign ships no glibc Linux build at all, and
# this base image (node:22-alpine) is musl-libc itself, so this is the only Linux target
# that fits either way (it's also a static-pie binary, confirmed via `file`, so it runs
# fine on glibc hosts too — the same download is used for ubuntu-latest CI).
#
# Two different hashes, deliberately not conflated: RCODESIGN_TARBALL_SHA256 verifies
# the downloaded .tar.gz against the release's own published SHA256SUMS (confirmed when
# this pin was last updated); RCODESIGN_SHA256 is the EXTRACTED BINARY's own hash — a
# different value from the tarball's — which is what packages/repacker's
# assertPinnedBinary (src/sign.ts) actually re-checks on every single sign/verify call,
# not just once here. Both verified at build time; the build fails if either disagrees.
ARG RCODESIGN_VERSION=0.29.0
ARG RCODESIGN_TARBALL_SHA256=dbe85cedd8ee4217b64e9a0e4c2aef92ab8bcaaa41f20bde99781ff02e600002
ARG RCODESIGN_SHA256=dab9a7465f96aba3c81e793775510f745b91a46b6418e89f7317b5d8fc7bcea2
RUN apk add --no-cache curl \
  && curl -fsSL -o /tmp/rcodesign.tar.gz "https://github.com/indygreg/apple-platform-rs/releases/download/apple-codesign/${RCODESIGN_VERSION}/apple-codesign-${RCODESIGN_VERSION}-x86_64-unknown-linux-musl.tar.gz" \
  && echo "${RCODESIGN_TARBALL_SHA256}  /tmp/rcodesign.tar.gz" | sha256sum -c - \
  && tar -xzf /tmp/rcodesign.tar.gz -C /tmp \
  && mv "/tmp/apple-codesign-${RCODESIGN_VERSION}-x86_64-unknown-linux-musl/rcodesign" /usr/local/bin/rcodesign \
  && chmod +x /usr/local/bin/rcodesign \
  && echo "${RCODESIGN_SHA256}  /usr/local/bin/rcodesign" | sha256sum -c - \
  && rm -rf /tmp/rcodesign.tar.gz "/tmp/apple-codesign-${RCODESIGN_VERSION}-x86_64-unknown-linux-musl" \
  && apk del curl
ENV RCODESIGN_PATH=/usr/local/bin/rcodesign
ENV RCODESIGN_SHA256=${RCODESIGN_SHA256}

COPY package.json package-lock.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/worker/package.json apps/worker/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/shell/package.json apps/shell/package.json
COPY packages/config/package.json packages/config/package.json
COPY packages/repacker/package.json packages/repacker/package.json
COPY packages/db/package.json packages/db/package.json
COPY packages/storage/package.json packages/storage/package.json
# packages/config, packages/db and packages/storage's full source must be present before
# `npm ci`, since their postinstall (tsup) needs real source files to build, not just the
# manifest — the root postinstall script builds every one of them unconditionally for
# every workspace install, whether or not this particular app depends on it.
COPY packages/config packages/config
COPY packages/db packages/db
COPY packages/storage packages/storage
RUN npm ci

COPY apps/worker apps/worker

WORKDIR /repo/apps/worker
CMD ["npx", "tsx", "src/index.ts"]
