const net = require('node:net')

function probePort(port) {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', (error) => {
      if (error.code === 'EADDRINUSE' || error.code === 'EACCES') {
        resolve(false)
      } else {
        reject(error)
      }
    })
    server.listen(port, '127.0.0.1', () => {
      server.close((error) => {
        if (error) reject(error)
        else resolve(true)
      })
    })
  })
}

async function findAvailablePort(firstPort = 8000, lastPort = 8099) {
  for (let port = firstPort; port <= lastPort; port += 1) {
    if (await probePort(port)) return port
  }

  throw new Error(
    `No free local port is available between ${firstPort} and ${lastPort}. Close another local server and try again.`,
  )
}

module.exports = { findAvailablePort }
