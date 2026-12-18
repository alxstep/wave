"""Public resolution names and the actual series fetched for each request."""
from typing import Annotated
from pydantic import AfterValidator, StringConstraints

LIMITS = dict(t=100000, s=59, m=59, h=24, d=365, w=52, M=12, y=10)
PRESETS = ["1m","2m","3m","5m","10m","15m","20m","30m","45m",
           "1h","2h","3h","4h","6h","8h","12h","1d","2d","3d","1w","2w","1M","3M","6M","1y"]
FAST = ["1t","10t","50t","100t","500t","1000t","1s","5s","10s","15s","30s"]


def validate_frame(frame):
    if int(frame[:-1]) > LIMITS[frame[-1]]:
        raise ValueError("Interval exceeds supported range")
    return frame


Frame = Annotated[str, StringConstraints(pattern=r"^[1-9][0-9]{0,5}[tsmhdwMy]$"),
                  AfterValidator(validate_frame)]


def supported(source):
    return (FAST if source != "schwab" else []) + PRESETS + ([] if source == "alpaca" else ["chain"])


def base_frame(source, frame):
    unit = frame[-1]
    if unit in "ts":
        if source == "schwab":
            raise ValueError("Select Alpaca IEX or Server demo for ticks and second bars.")
        return "1t"
    if unit in "mh":
        if unit == "m" and (source == "alpaca" or
                            source == "schwab" and frame in ("5m","10m","15m","30m")):
            return frame
        return "1m"
    return "1d"
