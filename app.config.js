module.exports = ({ config }) => {
  const url = new URL(process.env.EXPO_PUBLIC_SCANNER_API_URL || 'http://10.0.2.2:4365')
  const loopback = ['127.0.0.1', 'localhost', '10.0.2.2'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
    throw new Error('The scanner endpoint must use HTTPS outside a local Android test.')
  }
  return {
    ...config,
    plugins: [
      ...(config.plugins ?? []),
      ['expo-build-properties', { android: { usesCleartextTraffic: url.protocol === 'http:' } }],
    ],
  }
}
