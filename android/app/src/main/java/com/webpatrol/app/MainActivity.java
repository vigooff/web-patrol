package com.webpatrol.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SecureLocationPlugin.class); // harus sebelum super.onCreate
        super.onCreate(savedInstanceState);
    }
}
