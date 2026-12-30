#version 300 es
// Un objet : une image posée dans le monde, tournée et parfois retournée.

layout(location = 0) in vec2 a_corner;   // coin du quad, dans [-1, 1]²

uniform mat3 u_viewProjection;
uniform float u_pixelsPerUnit;
uniform vec2 u_center;
uniform vec2 u_halfSize;
uniform float u_rotation;
uniform float u_flip;                     // -1 = image miroir

out vec2 v_local;
out vec2 v_uv;

void main() {
  // Un pixel de marge pour adoucir les bords.
  vec2 local = a_corner * (u_halfSize + 1.0 / u_pixelsPerUnit);
  float c = cos(u_rotation);
  float s = sin(u_rotation);
  vec2 world = u_center + mat2(c, s, -s, c) * local;
  vec2 unit = local / u_halfSize;
  v_local = local;
  v_uv = vec2(0.5 + 0.5 * unit.x * u_flip, 0.5 - 0.5 * unit.y);   // la texture a son origine en haut
  gl_Position = vec4((u_viewProjection * vec3(world, 1.0)).xy, 0.0, 1.0);
}
