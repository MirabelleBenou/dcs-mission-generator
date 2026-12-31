/** WebGL 2, as much of it as the view needs. What is made here is given back by `dispose`. */

const MOST_SHARP = 8;

/** @returns {Gpu | null}  null when the device has no WebGL 2 */
export function openGpu(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: false });
  return gl && new Gpu(gl);
}

class Gpu {
  constructor(gl) {
    this.gl = gl;
  }

  /**
   * A program. `use(uniforms)` takes it in hand and sets what it is given: a number, a vector or a matrix; what the program does not have
   * is left out. `samplers`: the name of each texture, by its place.
   */
  program(vertex, fragment, samplers = []) {
    const { gl } = this, program = gl.createProgram(), places = new Map();
    const shaders = [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]].map(([type, source]) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      return shader;
    });
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error([gl.getProgramInfoLog(program), ...shaders.map(shader => gl.getShaderInfoLog(shader))].join('\n'));
    }
    shaders.forEach(shader => gl.deleteShader(shader));
    const placeOf = name => {
      if (!places.has(name)) places.set(name, gl.getUniformLocation(program, name));
      return places.get(name);
    };
    gl.useProgram(program);
    samplers.forEach((name, unit) => name && gl.uniform1i(placeOf(name), unit));
    return {
      use(...uniforms) {
        gl.useProgram(program);
        this.set(...uniforms);
      },
      set(...uniforms) {
        for (const [name, value] of uniforms.flatMap(Object.entries)) {
          const place = placeOf(name);
          if (!place) continue;
          if (typeof value === 'number') gl.uniform1f(place, value);
          else if (value.length === 16) gl.uniformMatrix4fv(place, false, value);
          else gl[`uniform${value.length}fv`](place, value);
        }
      },
    };
  }

  /**
   * Something to draw: lists of numbers, each with the attributes that it holds.
   * @param {{ numbers: ArrayLike<number>, attributes: [number, number][], perInstance?: boolean }[]} lists  an attribute: its place, and
   *   how many numbers it has
   * @param {{ indices?: Uint32Array, corners?: number }} [options]  `corners`: when only the shader knows them, how many each instance has
   */
  mesh(lists, { indices, corners = 0 } = {}) {
    const { gl } = this, array = gl.createVertexArray(), buffers = [];
    gl.bindVertexArray(array);
    const counts = { corners: indices?.length ?? corners, instances: 0 };
    for (const { numbers, attributes, perInstance } of lists) {
      const stride = attributes.reduce((sum, [, size]) => sum + size, 0), buffer = gl.createBuffer();
      buffers.push(buffer);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, numbers instanceof Float32Array ? numbers : new Float32Array(numbers), gl.STATIC_DRAW);
      let offset = 0;
      for (const [place, size] of attributes) {
        gl.enableVertexAttribArray(place);
        gl.vertexAttribPointer(place, size, gl.FLOAT, false, stride * 4, offset * 4);
        gl.vertexAttribDivisor(place, perInstance ? 1 : 0);
        offset += size;
      }
      if (perInstance) counts.instances = numbers.length / stride;
      else if (!indices) counts.corners = numbers.length / stride;
    }
    if (indices) {
      buffers.push(gl.createBuffer());
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffers.at(-1));
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    }
    gl.bindVertexArray(null);
    return {
      /** @param {number} [from] @param {number} [count]  of the indices, for a part of it */
      draw(from = 0, count = counts.corners) {
        gl.bindVertexArray(array);
        if (indices) gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, from * 4);
        else gl.drawArraysInstanced(gl.TRIANGLES, 0, counts.corners, counts.instances || 1);
      },
      /** Other numbers in the first list, as many as before. @param {Float32Array} numbers */
      rewrite(numbers) {
        gl.bindBuffer(gl.ARRAY_BUFFER, buffers[0]);
        gl.bufferData(gl.ARRAY_BUFFER, numbers, gl.STREAM_DRAW);
      },
      free() {
        gl.deleteVertexArray(array);
        buffers.forEach(buffer => gl.deleteBuffer(buffer));
      },
    };
  }

  /** A picture, sharp from afar and from the side; `sharpen(false)` leaves that out, which costs a slow device a lot. */
  picture(canvas) {
    const { gl } = this, texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, canvas);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    this.#toTheEdge();
    const anisotropy = gl.getExtension('EXT_texture_filter_anisotropic');        // asked again after a context comes back
    let sharp = 0;
    const sharpen = isSharp => {
      const wanted = isSharp ? MOST_SHARP : 1;
      if (!anisotropy || wanted === sharp) return;
      sharp = wanted;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameterf(gl.TEXTURE_2D, anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, sharp);
    };
    sharpen(true);
    return { texture, sharpen, free: () => gl.deleteTexture(texture) };
  }

  /** A map of depths, for shadows. */
  depthMap(sizePx) {
    const { gl } = this, texture = gl.createTexture(), frame = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, sizePx, sizePx);
    for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, filter, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    this.#toTheEdge();
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, texture, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { texture, frame };
  }

  #toTheEdge() {
    const { gl } = this;
    for (const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, axis, gl.CLAMP_TO_EDGE);
  }

  bind(textures) {
    const { gl } = this;
    textures.forEach((texture, unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
    });
  }

  /** The device has room for a few contexts only: this one goes, with all that it holds. */
  dispose() {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
