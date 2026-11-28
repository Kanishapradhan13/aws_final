# Evidence index

| file | what it proves | requirement |
|------|----------------|-------------|
| phase0/20261128-220851-budgets-template-valid.txt | Budgets template passes lint and validation (not deployed) | Phase 0: budget alerts (partial) |
| phase0/20261128-221103-commit-msg-hook-strips-ai-attribution.txt | Hook strips AI attribution and keeps human co-authors | Phase 0: no AI attribution in commits |
| phase0/20261128-220851-tool-versions.txt | Required tools are installed (node 24) | Phase 0: tools found |
| phase0/20261128-221400-budgets-deployed-with-alerts.txt | Budgets cafe-warning $30 and cafe-cap $60 are deployed with email alerts | Phase 0: budget alerts |
| phase-a/20261128-223125-npm-test-passes.txt | 103 unit tests pass for both services: prices, order limit, pickup code, one write, status steps, staff checks | Phase A: npm test passes |
| phase-a/20261128-223125-npm-lint-passes.txt | ESLint passes for both services | Code quality: lint |
| phase-a/20261128-223125-compose-up-build-healthy.txt | Compose builds ARM64 non-root images, creates the four tables, services are healthy | Phase A: runs in docker compose; ARM64 |
| phase-a/20261128-223125-local-smoke-order-rules.txt | curl run: pickup code, server prices, 4th open order rejected, student gets 403, status only moves forward | Phase A: order checkpoint and business rules |
