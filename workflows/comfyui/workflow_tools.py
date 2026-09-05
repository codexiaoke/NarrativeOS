"""Build, inspect and run the companion ComfyUI graphs with the standard library."""

import argparse
import json
from pathlib import Path
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid


def request(endpoint, route, data=None):
    body = None if data is None else json.dumps(data, ensure_ascii=False).encode()
    req = urllib.request.Request(
        endpoint.rstrip('/') + route,
        data=body,
        headers={'Content-Type': 'application/json'},
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        raise RuntimeError(error.read().decode()) from error


def ui_graph(prompt, specs, positions=None, note=''):
    """Create normal independent nodes; all execution edges remain visible."""
    positions = positions or {}
    nodes, links, lookup = [], [], {}
    for index, (key, value) in enumerate(prompt.items()):
        kind = value['class_type']
        spec = specs[kind]
        node = {
            'id': int(key), 'type': kind,
            'pos': list(positions.get(int(key), ((index % 5) * 420, (index // 5) * 550))),
            'size': [360, 190], 'flags': {}, 'order': index, 'mode': 0,
            'inputs': [], 'outputs': [],
            'properties': {'Node name for S&R': kind, 'cnr_id': 'comfy-core'},
            'widgets_values': [], 'title': value.get('_meta', {}).get('title', kind),
        }
        for group in ('required', 'optional'):
            definitions = spec['input'].get(group, {})
            for name in spec.get('input_order', {}).get(group, definitions):
                if name not in value['inputs']:
                    continue
                definition = definitions[name]
                datatype = definition[0]
                options = definition[1] if len(definition) > 1 else {}
                current = value['inputs'][name]
                is_widget = isinstance(datatype, list) or datatype in (
                    'INT', 'FLOAT', 'STRING', 'BOOLEAN', 'COMBO'
                )
                linked = (
                    isinstance(current, list) and len(current) == 2
                    and str(current[0]) in prompt and isinstance(current[1], int)
                )
                if linked or not is_widget:
                    port = {'name': name, 'type': 'COMBO' if isinstance(datatype, list) else datatype, 'link': None}
                    if is_widget:
                        port['widget'] = {'name': name}
                    node['inputs'].append(port)
                if is_widget:
                    node['widgets_values'].append(options.get('default', 0) if linked else current)
                    if options.get('control_after_generate'):
                        node['widgets_values'].append('fixed')
        if kind in ('LoadImage', 'LoadImageMask'):
            node['widgets_values'].append('image')
        for slot, datatype in enumerate(spec['output']):
            node['outputs'].append({
                'name': spec.get('output_name', spec['output'])[slot],
                'type': datatype, 'links': [],
            })
        if kind in ('LoadImage', 'LoadImageMask', 'SaveImage', 'PreviewImage', 'MaskPreview'):
            node['size'] = [380, 490]
        if kind in ('CLIPTextEncode', 'KSampler', 'TextEncodeZImageOmni'):
            node['size'] = [360, 420]
        nodes.append(node)
        lookup[key] = node
    for key, value in prompt.items():
        for slot, port in enumerate(lookup[key]['inputs']):
            source, output_slot = value['inputs'][port['name']]
            source = str(source)
            actual_type = lookup[source]['outputs'][output_slot]['type']
            if actual_type != port['type']:
                raise ValueError(f'{source}:{output_slot} {actual_type} -> {key}:{port["name"]} {port["type"]}')
            link_id = len(links) + 1
            port['link'] = link_id
            lookup[source]['outputs'][output_slot]['links'].append(link_id)
            links.append([link_id, int(source), output_slot, int(key), slot, port['type']])
    last_id = max(map(int, prompt))
    if note:
        last_id += 1
        nodes.append({
            'id': last_id, 'type': 'MarkdownNote', 'pos': [0, -410], 'size': [780, 340],
            'flags': {}, 'order': len(nodes), 'mode': 0, 'inputs': [], 'outputs': [],
            'properties': {}, 'widgets_values': [note], 'title': '使用说明 / Test status',
            'color': '#234', 'bgcolor': '#345',
        })
    return {
        'id': str(uuid.uuid4()), 'revision': 0, 'last_node_id': last_id,
        'last_link_id': len(links), 'nodes': nodes, 'links': links,
        'groups': [], 'config': {}, 'extra': {'ds': {'scale': 0.5, 'offset': [30, 460]}},
        'version': 0.4,
    }


def save_graph(root, stem, prompt, specs, *, positions=None, note=''):
    for node in prompt.values():
        for field in ('text', 'prompt'):
            text = node['inputs'].get(field)
            if isinstance(text, str) and any('\u4e00' <= c <= '\u9fff' for c in text):
                raise ValueError(f'Non-English test prompt in {stem}')
    graph = ui_graph(prompt, specs, positions, note)
    for suffix, content in (('.api.json', prompt), ('.json', graph)):
        (root / (stem + suffix)).write_text(json.dumps(content, ensure_ascii=False, indent=2) + '\n')
    return graph


def register(endpoint, path, name):
    route = '/userdata/' + urllib.parse.quote('workflows/' + name + '.json', safe='')
    return request(endpoint, route, json.loads(path.read_text()))


def run(endpoint, api_path, output_dir, timeout=600):
    prompt = json.loads(api_path.read_text())
    graph_path = api_path.with_name(api_path.name.replace('.api.json', '.json'))
    payload = {'prompt': prompt, 'client_id': 'narrativeos-workflow-suite'}
    if graph_path.exists():
        payload['extra_data'] = {'extra_pnginfo': {'workflow': json.loads(graph_path.read_text())}}
    job = request(endpoint, '/prompt', payload)
    print(json.dumps(job), flush=True)
    output_dir.mkdir(parents=True, exist_ok=True)
    (output_dir / 'job.json').write_text(json.dumps(job, indent=2))
    start = time.monotonic()
    while time.monotonic() - start < timeout:
        history = request(endpoint, '/history/' + job['prompt_id'])
        if history:
            result = history[job['prompt_id']]
            (output_dir / 'history.json').write_text(json.dumps(result, ensure_ascii=False, indent=2))
            print(json.dumps(result['status'], ensure_ascii=False), flush=True)
            for node, output in result.get('outputs', {}).items():
                for index, entry in enumerate(output.get('images', [])):
                    query = urllib.parse.urlencode({k: entry[k] for k in ('filename', 'subfolder', 'type')})
                    target = output_dir / f'{node}-{index}.png'
                    with urllib.request.urlopen(endpoint + '/view?' + query, timeout=30) as response:
                        target.write_bytes(response.read())
                    print(str(target), flush=True)
            if result['status']['status_str'] != 'success':
                raise RuntimeError('ComfyUI execution failed; see history.json')
            return result
        time.sleep(3)
    raise TimeoutError(f'Job {job["prompt_id"]} is still pending; it has not been cancelled.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--endpoint', default='http://127.0.0.1:8188')
    sub = parser.add_subparsers(dest='command', required=True)
    register_parser = sub.add_parser('register')
    register_parser.add_argument('workflow', type=Path)
    register_parser.add_argument('name')
    run_parser = sub.add_parser('run')
    run_parser.add_argument('api_workflow', type=Path)
    run_parser.add_argument('output_directory', type=Path)
    run_parser.add_argument('--timeout', type=int, default=600)
    arguments = parser.parse_args()
    if arguments.command == 'register':
        print(register(arguments.endpoint, arguments.workflow, arguments.name))
    else:
        run(arguments.endpoint, arguments.api_workflow, arguments.output_directory, arguments.timeout)
