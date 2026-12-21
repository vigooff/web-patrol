package com.webpatrol.app;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationManager;
import android.os.SystemClock;

import androidx.core.content.ContextCompat;
import androidx.core.location.LocationCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.location.CurrentLocationRequest;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.Priority;

/** Posisi GPS baru beserta tanda lokasi palsu dari Android, dalam satu paket. */
@CapacitorPlugin(name = "SecureLocation")
public class SecureLocationPlugin extends Plugin {

    @PluginMethod
    public void getPosition(PluginCall call) {
        if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.ACCESS_FINE_LOCATION)
                != PackageManager.PERMISSION_GRANTED) {
            call.reject("Izin lokasi presisi belum diberikan");
            return;
        }

        CurrentLocationRequest request = new CurrentLocationRequest.Builder()
                .setPriority(Priority.PRIORITY_HIGH_ACCURACY)
                .setMaxUpdateAgeMillis(0)
                .setDurationMillis(15000)
                .build();

        LocationServices.getFusedLocationProviderClient(getContext())
                .getCurrentLocation(request, null)
                .addOnSuccessListener(location -> {
                    if (location == null) {
                        reportMockOrReject(call, "tidak ada posisi baru dalam 15 detik");
                        return;
                    }
                    resolve(call, location);
                })
                .addOnFailureListener(e -> reportMockOrReject(call, String.valueOf(e.getMessage())));
    }

    /**
     * Posisi baru gagal didapat. Posisi terakhir HANYA dipakai kalau ditandai palsu
     * (supaya bisa dilaporkan). Posisi lama yang asli tidak pernah dijadikan bukti.
     */
    @SuppressWarnings("MissingPermission") // sudah dicek di getPosition
    private void reportMockOrReject(PluginCall call, String reason) {
        LocationManager manager = (LocationManager) getContext().getSystemService(Context.LOCATION_SERVICE);
        for (String provider : manager.getProviders(true)) {
            Location last = manager.getLastKnownLocation(provider);
            if (isRecentMock(last)) {
                resolve(call, last);
                return;
            }
        }
        LocationServices.getFusedLocationProviderClient(getContext())
                .getLastLocation()
                .addOnSuccessListener(last -> {
                    if (isRecentMock(last)) resolve(call, last);
                    else call.reject(reason);
                })
                .addOnFailureListener(e -> call.reject(reason));
    }

    private boolean isRecentMock(Location location) {
        return location != null
                && LocationCompat.isMock(location)
                && SystemClock.elapsedRealtimeNanos() - location.getElapsedRealtimeNanos() < 60_000_000_000L;
    }

    private void resolve(PluginCall call, Location location) {
        JSObject result = new JSObject();
        result.put("latitude", location.getLatitude());
        result.put("longitude", location.getLongitude());
        result.put("accuracy", location.getAccuracy());
        result.put("timestamp", location.getTime());
        result.put("isMock", LocationCompat.isMock(location));
        call.resolve(result);
    }
}
