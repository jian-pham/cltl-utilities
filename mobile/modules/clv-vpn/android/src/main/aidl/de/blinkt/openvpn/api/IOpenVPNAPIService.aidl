package de.blinkt.openvpn.api;

import android.content.Intent;
import de.blinkt.openvpn.api.IOpenVPNStatusCallback;

/**
 * The part of the remote control interface of "OpenVPN for Android" that is used here.
 * The package, the names and the numbers are given by that app and must not change.
 */
interface IOpenVPNAPIService {
    void startVPN(in String inlineConfig) = 3;
    Intent prepare(in String packageName) = 4;
    Intent prepareVPNService() = 5;
    void disconnect() = 6;
    void registerStatusCallback(in IOpenVPNStatusCallback callback) = 9;
}
