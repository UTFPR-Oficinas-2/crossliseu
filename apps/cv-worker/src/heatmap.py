"""Heatmap: trajectories.csv -> one PNG per robot.

Only reads the CSV (and one background image); it never touches the video
pipeline, so heatmaps can be regenerated from a saved CSV at any time.
"""
import logging
import math
from pathlib import Path

import cv2
import matplotlib
import numpy as np

matplotlib.use("Agg")  # no window: matplotlib draws straight to a file
import matplotlib.pyplot as plt  # noqa: E402  (must come after matplotlib.use)

from storage import load_trajectories  # noqa: E402

log = logging.getLogger(__name__)

# Opacity of a cell goes from MIN_ALPHA (barely visited) to MAX_ALPHA (at vmax), following
# sqrt(time / vmax); cells under MIN_STRENGTH stay clear
MAX_ALPHA = 0.92
MIN_ALPHA = 0.3
MIN_STRENGTH = 0.03
# How bright the arena photo shows behind the heat: 0 = page background, 1 = original greys
ARENA_BRIGHTNESS = 0.55
# Defaults matching the web app (config.HEATMAP_THEME overrides them)
DEFAULT_THEME = {"background": "#111315", "text": "#f3f1ec", "muted": "#a6adb5", "border": "#363b42"}


def occupancy_grid(points, width, height, cell_px):
    """Count in how many frames the robot was inside each grid cell.

    Returns an array shaped (rows, cols) like the image: rows = y, cols = x.
    Missed frames are ignored.
    """
    xs = [point.x for point in points if point.detected]
    ys = [point.y for point in points if point.detected]

    counts, _, _ = np.histogram2d(
        ys, xs,
        bins=[math.ceil(height / cell_px), math.ceil(width / cell_px)],
        range=[[0, height], [0, width]],
    )
    return counts


def frame_duration_s(points):
    """Seconds per frame, taken from the CSV itself (no need for the video)."""
    first, last = points[0], points[-1]
    if last.frame == first.frame:
        return 0.0
    return (last.timestamp_s - first.timestamp_s) / (last.frame - first.frame)


def smooth(grid, sigma_cells):
    """Gaussian blur so the map shows regions instead of a checkerboard.

    The blur spreads values but keeps the total, so the sum is still the time tracked.
    """
    if sigma_cells <= 0:
        return grid
    return cv2.GaussianBlur(grid.astype(np.float32), (0, 0), sigma_cells)


def side_colormap(color, theme, core_whiteness=0.8):
    """One side's colour scale for a dark page: dim colour -> the colour -> bright core.

    `color` is a hex colour (config.HEATMAP_COLORS) or a matplotlib colormap name.
    core_whiteness: how close to white the most visited cells get (0 = the colour itself).
    """
    if color in matplotlib.colormaps:
        return matplotlib.colormaps[color]
    base = np.array(matplotlib.colors.to_rgb(color))
    page = np.array(matplotlib.colors.to_rgb(theme["background"]))
    # Opacity already fades the quiet cells, so the colour itself only darkens a little:
    # darkening both made the light colours (pink) look washed out
    dim = page + (base - page) * 0.75
    core = base + (1.0 - base) * core_whiteness
    return matplotlib.colors.LinearSegmentedColormap.from_list(
        f"side-{color}", [dim, base, core],
    )


def contrast_vmax(grids, percentile):
    """Top of the colour scale: a high percentile of the visited cells, not the single maximum,
    so one spot where a robot sat still does not leave the rest of its path faint."""
    values = np.concatenate([grid[grid > 0].ravel() for grid in grids]) if grids else np.empty(0)
    if values.size == 0:
        return 1.0
    return float(np.percentile(values, percentile)) or float(values.max()) or 1.0


def draw_map(background_bgr, layers, title, subtitle, theme, path):
    """The arena (dimmed) with one heat layer per robot, in the web app's dark style.

    layers: [(seconds_grid, colormap, colour bar label, vmax), ...]. Each layer is as opaque as
    the time spent in a cell (sqrt, so short visits still show), so overlapping layers mix.
    """
    height, width = background_bgr.shape[:2]
    bg = theme["background"]

    fig, ax = plt.subplots(figsize=(10, 6.4), dpi=120, layout="constrained", facecolor=bg)
    ax.set_facecolor(bg)

    # Arena photo in dark greys: from the page colour to a mid grey, so the heat stands out
    gray = cv2.cvtColor(background_bgr, cv2.COLOR_BGR2GRAY)
    arena_cmap = matplotlib.colors.LinearSegmentedColormap.from_list(
        "arena", [bg, matplotlib.colors.to_rgb(theme["muted"])],
    )
    ax.imshow(gray, cmap=arena_cmap, vmin=0, vmax=255 / max(ARENA_BRIGHTNESS, 1e-3))

    for grid, cmap, label, vmax in layers:
        norm = matplotlib.colors.Normalize(vmin=0, vmax=vmax, clip=True)
        # Stretch the grid to the image, so the edge of the heat follows the data, not the cells
        grid = cv2.resize(grid, (width, height), interpolation=cv2.INTER_LINEAR)
        strength = np.clip(grid / vmax, 0, 1)
        alpha = np.where(
            strength > MIN_STRENGTH, MIN_ALPHA + (MAX_ALPHA - MIN_ALPHA) * np.sqrt(strength), 0.0,
        )
        ax.imshow(grid, cmap=cmap, norm=norm, alpha=alpha)

        colorbar = fig.colorbar(
            matplotlib.cm.ScalarMappable(norm=norm, cmap=cmap), ax=ax, fraction=0.03, pad=0.02,
        )
        colorbar.set_label(label, color=theme["muted"], fontsize=9)
        colorbar.ax.tick_params(colors=theme["muted"], labelsize=8, length=0)
        colorbar.outline.set_edgecolor(theme["border"])

    # Small left-aligned header, like the site's card titles (the page around the image already
    # says "Mapa de calor"); details in the muted colour
    fig.suptitle(title.upper(), x=0.01, ha="left", fontsize=13, fontweight="bold",
                 color=theme["text"])
    ax.set_title(subtitle, loc="left", fontsize=9.5, color=theme["muted"], pad=6)
    ax.set_axis_off()

    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(path, bbox_inches="tight", facecolor=bg, pad_inches=0.15)
    plt.close(fig)  # free the memory; matters when generating many images
    return path


def render_heatmap(seconds_grid, background_bgr, title, subtitle, colormap, path,
                   theme=None, percentile=98):
    """One robot's map, scaled to its own path."""
    theme = theme or DEFAULT_THEME
    vmax = contrast_vmax([seconds_grid], percentile)
    return draw_map(background_bgr, [(seconds_grid, colormap, "time in cell (s)", vmax)],
                    title, subtitle, theme, path)


def render_combined_heatmap(seconds_grids, background_bgr, title, subtitle, colormaps, labels, path,
                            theme=None, percentile=98):
    """Both robots on one map, each in its own colour and scaled to its own path.

    With one shared scale, a robot that sat still sets the top and the other one, moving around,
    nearly vanishes. Each colour bar shows that robot's own seconds.
    """
    theme = theme or DEFAULT_THEME
    layers = [(grid, colormaps[rid], f"{labels[rid]}: time in cell (s)",
               contrast_vmax([grid], percentile))
              for rid, grid in seconds_grids.items()]
    return draw_map(background_bgr, layers, title, subtitle, theme, path)


def generate_heatmaps(csv_path, background_bgr, output_dir, robot_names, colors,
                      title, cell_px, blur_cells, theme=None, percentile=98):
    """Read trajectories.csv and write heatmap_robot<id>.png for every robot, plus
    heatmap_combined.png with both robots on one map.

    colors: {robot_id: hex colour or matplotlib colormap name}; theme: the page colours
    (config.HEATMAP_THEME); percentile: top of the colour scale (config.HEATMAP_CONTRAST_PERCENTILE).
    Returns (robot heatmap paths, combined heatmap path); the latter is None if it could not
    be drawn.
    """
    theme = {**DEFAULT_THEME, **(theme or {})}
    height, width = background_bgr.shape[:2]
    trajectories = load_trajectories(csv_path)
    colormaps = {rid: side_colormap(colors.get(rid, theme["muted"]), theme) for rid in trajectories}
    # On the combined map both cores would turn white and look the same: keep each side's hue
    combined_colormaps = {
        rid: side_colormap(colors.get(rid, theme["muted"]), theme, core_whiteness=0.3)
        for rid in trajectories
    }
    paths = []
    seconds_grids = {}
    tracked = {}

    for robot_id, points in trajectories.items():
        seconds_per_frame = frame_duration_s(points)
        counts = occupancy_grid(points, width, height, cell_px)
        seconds_grid = smooth(counts, blur_cells) * seconds_per_frame
        seconds_grids[robot_id] = seconds_grid

        detected = int(counts.sum())
        tracked[robot_id] = detected * seconds_per_frame
        subtitle = (
            f"Robot {robot_id} ({robot_names.get(robot_id, '?')}) · "
            f"{detected} of {len(points)} frames · "
            f"{detected * seconds_per_frame:.1f} s tracked"
        )

        paths.append(render_heatmap(
            seconds_grid, background_bgr, title, subtitle, colormaps[robot_id],
            Path(output_dir) / f"heatmap_robot{robot_id}.png", theme, percentile,
        ))

    # Both robots on one map, from the same grids as the maps above. It is an extra: if it
    # cannot be drawn, the per-robot maps are already written and the analysis still succeeds
    labels = {rid: f"Robot {rid} ({robot_names.get(rid, '?')})" for rid in seconds_grids}
    combined_subtitle = " · ".join(f"{labels[rid]} {tracked[rid]:.1f} s tracked" for rid in seconds_grids)
    try:
        combined_path = render_combined_heatmap(
            seconds_grids, background_bgr, title, combined_subtitle, combined_colormaps, labels,
            Path(output_dir) / "heatmap_combined.png", theme, percentile,
        )
    except Exception:
        log.exception("Could not draw the combined heatmap; keeping the per-robot maps")
        combined_path = None

    return paths, combined_path
