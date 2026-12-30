#version 300 es
precision highp float;

in vec2 v_local;
in vec2 v_uv;

uniform sampler2D u_image;               // prémultipliée au chargement
uniform float u_pixelsPerUnit;
uniform vec2 u_halfSize;
uniform float u_opacity;

out vec4 outColor;

void main() {
  vec2 inside = (u_halfSize - abs(v_local)) * u_pixelsPerUnit;
  float coverage = clamp(min(inside.x, inside.y) + 0.5, 0.0, 1.0);
  outColor = texture(u_image, v_uv) * u_opacity * coverage;
}
