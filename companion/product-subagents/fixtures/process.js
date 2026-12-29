// Short-lived local process for exercising the actual OS pipes and cancellation.
if (process.argv[2] === 'echo') {
  process.stdin.pipe(process.stdout)
} else if (process.argv[2] === 'hold') {
  process.stdout.write('partial')
  setTimeout(() => process.exit(0), 1800)
} else {
  const out = Buffer.from('你好')
  const err = Buffer.from('错误')
  process.stdout.write(out.subarray(0, 1))
  process.stderr.write(err.subarray(0, 1))
  setTimeout(() => {
    process.stdout.write(out.subarray(1))
    process.stderr.write(err.subarray(1))
    process.exitCode = 7
  }, 80)
}
