export function patchHunks(patch) {
  const hunks = []
  let hunk
  for (const line of patch.split('\n')) {
    const header = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line)
    if (header) {
      hunk = {
        label: line,
        oldLine: Number(header[1]),
        newLine: Number(header[3]),
        before: [],
        after: [],
      }
      hunks.push(hunk)
    } else if (hunk) {
      if (line.startsWith(' ') || line.startsWith('-'))
        hunk.before.push(line.slice(1))
      if (line.startsWith(' ') || line.startsWith('+'))
        hunk.after.push(line.slice(1))
    }
  }
  return hunks
}
