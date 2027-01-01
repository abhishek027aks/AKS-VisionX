const assert = require('node:assert/strict')
const net = require('node:net')
const test = require('node:test')

const { findAvailablePort } = require('./port.cjs')

function listen(port = 0) {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => resolve(server))
  })
}

test('finds the next free port when the preferred port is occupied', async () => {
  const occupied = await listen()
  try {
    const occupiedPort = occupied.address().port
    const nextPort = await findAvailablePort(occupiedPort, occupiedPort + 1)
    assert.equal(nextPort, occupiedPort + 1)
  } finally {
    await new Promise((resolve, reject) =>
      occupied.close((error) => error ? reject(error) : resolve()),
    )
  }
})

test('reports when every port in the configured range is occupied', async () => {
  const first = await listen()
  const secondPort = first.address().port + 1
  const second = await listen(secondPort)
  try {
    await assert.rejects(
      findAvailablePort(first.address().port, secondPort),
      /No free local port is available/,
    )
  } finally {
    await Promise.all(
      [first, second].map(
        (server) => new Promise((resolve, reject) =>
          server.close((error) => error ? reject(error) : resolve()),
        ),
      ),
    )
  }
})

test('does not fall back when the only authorized origin port is occupied', async () => {
  const occupied = await listen()
  const port = occupied.address().port
  try {
    await assert.rejects(
      findAvailablePort(port, port),
      /No free local port is available/,
    )
  } finally {
    await new Promise((resolve, reject) =>
      occupied.close((error) => error ? reject(error) : resolve()),
    )
  }
})
