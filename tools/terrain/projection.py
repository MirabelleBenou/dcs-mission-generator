"""Latitude and longitude <-> DCS metres (x north, y east).

Every DCS theatre is a transverse Mercator map with its own centre and offsets. The parameters are facts of the game,
as published by pydcs; the series is Krueger's, to the fourth order, exact to the millimetre over a theatre.
"""
import math

import numpy as np

# theatre: central meridian, false easting, false northing
THEATRES = {
    'Caucasus': (33.0, -99517.0, -4998115.0),
    'GermanyCW': (21.0, 35427.62, -6061633.128),
    'MarianaIslands': (147.0, 238418.0, -1491840.0),
    'MarianaIslandsWWII': (147.0, 238418.0, -1491840.0),
    'Nevada': (-117.0, -193996.81, -4410028.064),
    'Normandy': (-3.0, -195526.0, -5484813.0),
    'PersianGulf': (57.0, 75756.0, -2894933.0),
    'Syria': (39.0, 282801.0, -3879866.0),
}

_A = 6378137.0
_F = 1 / 298.257223563
_N = _F / (2 - _F)
_SCALE = 0.9996 * _A / (1 + _N) * (1 + _N**2 / 4 + _N**4 / 64)
_ALPHA = (
    _N / 2 - 2 * _N**2 / 3 + 5 * _N**3 / 16 + 41 * _N**4 / 180,
    13 * _N**2 / 48 - 3 * _N**3 / 5 + 557 * _N**4 / 1440,
    61 * _N**3 / 240 - 103 * _N**4 / 140,
    49561 * _N**4 / 161280,
)
_BETA = (
    _N / 2 - 2 * _N**2 / 3 + 37 * _N**3 / 96 - _N**4 / 360,
    _N**2 / 48 + _N**3 / 15 - 437 * _N**4 / 1440,
    17 * _N**3 / 480 - 37 * _N**4 / 840,
    4397 * _N**4 / 161280,
)
_DELTA = (
    2 * _N - 2 * _N**2 / 3 - 2 * _N**3 + 116 * _N**4 / 45,
    7 * _N**2 / 3 - 8 * _N**3 / 5 - 227 * _N**4 / 45,
    56 * _N**3 / 15 - 136 * _N**4 / 35,
    4279 * _N**4 / 630,
)


def to_metres(theatre, lat, lon):
    """Degrees to DCS metres: an array (…, 2) of x, y."""
    centre, easting, northing = THEATRES[theatre]
    phi = np.radians(np.asarray(lat, float))
    dlon = np.radians(np.asarray(lon, float) - centre)
    sin_phi = np.sin(phi)
    q = 2 * math.sqrt(_N) / (1 + _N)
    t = np.sinh(np.arctanh(sin_phi) - q * np.arctanh(q * sin_phi))
    xi0 = np.arctan2(t, np.cos(dlon))
    eta0 = np.arctanh(np.sin(dlon) / np.sqrt(1 + t * t))
    xi, eta = xi0, eta0
    for j, a in enumerate(_ALPHA, 1):
        xi = xi + a * np.sin(2 * j * xi0) * np.cosh(2 * j * eta0)
        eta = eta + a * np.cos(2 * j * xi0) * np.sinh(2 * j * eta0)
    return np.stack([_SCALE * xi + northing, _SCALE * eta + easting], -1)


def to_degrees(theatre, x, y):
    """DCS metres to degrees: latitudes, longitudes."""
    centre, easting, northing = THEATRES[theatre]
    xi = (np.asarray(x, float) - northing) / _SCALE
    eta = (np.asarray(y, float) - easting) / _SCALE
    xi1, eta1 = xi, eta
    for j, b in enumerate(_BETA, 1):
        xi1 = xi1 - b * np.sin(2 * j * xi) * np.cosh(2 * j * eta)
        eta1 = eta1 - b * np.cos(2 * j * xi) * np.sinh(2 * j * eta)
    chi = np.arcsin(np.sin(xi1) / np.cosh(eta1))
    phi = chi
    for j, d in enumerate(_DELTA, 1):
        phi = phi + d * np.sin(2 * j * chi)
    return np.degrees(phi), centre + np.degrees(np.arctan2(np.sinh(eta1), np.cos(xi1)))


def to_pixels(theatre, x, y, zoom):
    """DCS metres to web map pixels at a zoom: columns, rows (0 at the north-west corner of the world)."""
    lat, lon = to_degrees(theatre, x, y)
    size = 256 * 2**zoom
    return (lon + 180) / 360 * size, (1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * size


def from_pixels(theatre, column, row, zoom):
    """Web map pixels at a zoom to DCS metres: an array (…, 2) of x, y."""
    size = 256 * 2**zoom
    lat = np.degrees(np.arctan(np.sinh(math.pi * (1 - 2 * np.asarray(row, float) / size))))
    return to_metres(theatre, lat, np.asarray(column, float) / size * 360 - 180)
