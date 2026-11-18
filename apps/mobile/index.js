// Runs before anything else, so libraries that read the crypto global when they load find it.
import './src/lib/polyfills';
import 'expo-router/entry';
