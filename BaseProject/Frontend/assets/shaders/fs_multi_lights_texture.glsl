#version 300 es
// basado en solution_fs_phong.glsl de la rama phong del profesor
// suma la luz ambiental y varias luces puntuales con atenuacion, como 06_light_textures del profesor
precision highp float;

#define MAX_LIGHTS 64

in vec3 v_normal;
in vec3 v_surfaceWorldPosition;
in vec3 v_surfaceToView;
in vec4 v_color;
in vec2 v_texCoord;
uniform sampler2D u_texture;

// uniforms de la escena
uniform vec4 u_ambientLight;
// luces puntuales, solo se usan las primeras u_numLights
uniform int u_numLights;
uniform vec3 u_lightWorldPosition[MAX_LIGHTS];
uniform vec4 u_diffuseLight[MAX_LIGHTS];
uniform vec4 u_specularLight[MAX_LIGHTS];
// atenuacion de las luces puntuales con la distancia
uniform float u_constant;
uniform float u_linear;
uniform float u_quadratic;

// uniforms del modelo
uniform vec4 u_ambientColor;
uniform vec4 u_diffuseColor;
uniform vec4 u_specularColor;
uniform float u_shininess;

out vec4 outColor;

// parte difusa y especular de una luz que llega en la direccion toLight
vec2 phong(vec3 normal, vec3 toLight, vec3 toView) {
    vec3 reflectionVector = 2.0 * dot(toLight, normal) * normal - toLight;
    float diffuse = max(dot(normal, toLight), 0.0);
    float specular = 0.0;
    if (diffuse > 0.0) {
        float specular_dot = dot(toView, reflectionVector);
        if (specular_dot > 0.0) {
            specular = pow(specular_dot, u_shininess);
        }
    }
    return vec2(diffuse, specular);
}

void main() {
    // la normal se normaliza porque se interpola en cada fragmento
    vec3 normal = normalize(v_normal);
    vec3 toView = normalize(v_surfaceToView);
    vec4 material = texture(u_texture, v_texCoord);

    // luz ambiental
    vec4 color = u_ambientColor * material * u_ambientLight;

    // luces puntuales, su fuerza baja con la distancia
    for (int i = 0; i < MAX_LIGHTS; i++) {
        if (i >= u_numLights) break;
        vec3 toLight = u_lightWorldPosition[i] - v_surfaceWorldPosition;
        float d = length(toLight);
        float attenuation = 1.0 / (u_constant + u_linear * d + u_quadratic * d * d);
        vec2 light = phong(normal, toLight / d, toView);
        color += attenuation * light.x * u_diffuseColor * material * u_diffuseLight[i];
        color += attenuation * light.y * u_specularColor * u_specularLight[i];
    }

    outColor = vec4(color.rgb, 1.0);
}
