import { registerRootComponent } from 'expo';
import { AppRegistry, Platform } from 'react-native';
import App from './src/App';
import { clv } from './src/clv';

registerRootComponent(App);
// The buttons in the notification bar: see ActionService.kt.
if (Platform.OS === 'android') AppRegistry.registerHeadlessTask('clv-action', () => ({ action, isLocked }) => clv.act(action, isLocked));
