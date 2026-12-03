#version 300 es
// basado en solution_vs_phong.glsl de la rama phong del profesor
// el color del material viene de cada vertice
in vec4 a_position;
in vec3 a_normal;
in vec4 a_color;
in vec2 a_texCoord;

// uniforms de la escena
uniform vec3 u_viewWorldPosition;

// uniforms del modelo
uniform mat4 u_world;
uniform mat4 u_worldInverseTransform;
uniform mat4 u_worldViewProjection;

out vec3 v_normal;
out vec3 v_surfaceWorldPosition;
out vec3 v_surfaceToView;
out vec4 v_color;
out vec2 v_texCoord;

void main() {
    // transforma la posicion de los vertices
    gl_Position = u_worldViewProjection * a_position;

    // transforma la normal junto con el objeto
    v_normal = mat3(u_worldInverseTransform) * a_normal;

    // posicion del vertice en el mundo, cada luz calcula su direccion en el fragment shader
    v_surfaceWorldPosition = (u_world * a_position).xyz;

    // direccion del vertice hacia la camara
    v_surfaceToView = u_viewWorldPosition - v_surfaceWorldPosition;

    v_color = a_color;
    v_texCoord = a_texCoord;
}
