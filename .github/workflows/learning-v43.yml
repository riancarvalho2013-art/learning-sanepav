
name: Learning Academy - V43 Security

on:
  push:
    branches:
      - v43-seguranca
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: learning-v43-${{ github.ref }}
  cancel-in-progress: true

jobs:
  tenant-security:
    runs-on: ubuntu-24.04
    timeout-minutes: 30

    env:
      NODE_ENV: test
      LEARNING_MEDIA_MODE: sqlite
      LEARNING_BACKUP_DIRECTORY: ''
      LEARNING_NOTIFICATIONS_ENABLED: 'false'

    steps:
      - name: Checkout
        uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683
        with:
          persist-credentials: false

      - name: Configure Node
        uses: actions/setup-node@v4
        with:
          node-version: '24'

      - name: Initialize evidence
        run: mkdir -p "$RUNNER_TEMP/v43-security"

      - name: Install dependencies
        run: npm ci --ignore-scripts --omit=dev --no-audit --no-fund

      - name: Validate syntax
        run: node --check verify-tenant-v43.mjs

      - name: Run multi-tenant security tests
        run: |
          set -o pipefail
          node verify-tenant-v43.mjs 2>&1 |
            tee "$RUNNER_TEMP/v43-security/tenant.log"

      - name: Publish security evidence
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: Learning-Academy-V43-Security
          path: ${{ runner.temp }}/v43-security/
          retention-days: 30
