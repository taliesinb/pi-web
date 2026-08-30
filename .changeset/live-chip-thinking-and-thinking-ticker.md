---
"@jmfederico/pi-web": patch
---

Fix two defects in the live event chips above tool activity. Streaming thinking (and announced-but-unstarted tool calls) now turn the rightmost chip into the yellow live summary chip like running tools do; previously only tool executions with a running status were recognised, so nothing appeared live during most of a thinking phase. The thinking detail block now shows a bottom-anchored rolling window over the last two lines of streamed text; previously it hard-truncated stale line beginnings at 80 characters with ellipses, so the window showed old text instead of the live edge.
